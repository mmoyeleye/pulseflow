// Shared by checkin/ (reception) and patient-booking/ (patient's phone). Identical copies.
const crypto = require("crypto");

const DEPT = "GOPD";

// PLACEHOLDER FEES in naira. The hospital must set its real fees. To change them, edit this
// list in BOTH checkin/visitlib.js and patient-booking/visitlib.js, then redeploy.
// All purposes go to the single GOPD queue for now; the purpose decides the fee.
const PURPOSES = {
  GENERAL_CONSULTATION: { label: "General consultation", fee: 2000 },
  SPECIALIST_CONSULTATION: { label: "Specialist consultation", fee: 5000 },
  FOLLOW_UP: { label: "Follow-up visit", fee: 1000 },
  LAB_TESTS: { label: "Laboratory tests", fee: 1500 },
  PHARMACY_REFILL: { label: "Pharmacy refill", fee: 500 },
  ANTENATAL: { label: "Antenatal care", fee: 2000 },
  IMMUNISATION: { label: "Immunisation", fee: 1000 },
  OTHER: { label: "Other", fee: 2000 },
};

const MINUTES_PER_PATIENT = 10;

// The hospital day is the Lagos day (UTC+1, no daylight saving)
const lagosDate = () => new Date(Date.now() + 3600 * 1000).toISOString().split("T")[0];

// Fees can be changed by a supervisor (stored as CONFIG#FEES). A purpose with no saved fee
// uses the default above. Returns the purposes with the fees in force right now.
async function loadPurposes(db, table) {
  let saved = {};
  try {
    const res = await db.get({ TableName: table, Key: { PK: "CONFIG#FEES", SK: "CONFIG" } }).promise();
    saved = (res.Item && res.Item.fees) || {};
  } catch (err) {
    console.error("FEE_CONFIG_READ_FAILED", err);
  }
  const out = {};
  for (const [key, p] of Object.entries(PURPOSES)) {
    const fee = saved[key];
    out[key] = { label: p.label, fee: Number.isInteger(fee) && fee >= 0 ? fee : p.fee };
  }
  return out;
}

function estimateRange(ahead) {
  const low = Math.round(ahead * MINUTES_PER_PATIENT * 0.7);
  const high = Math.round(ahead * MINUTES_PER_PATIENT * 1.4) + 10;
  return { low, high };
}

function generateVisitRef() {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = crypto.randomBytes(6);
  let code = "";
  for (const b of bytes) code += alphabet[b % alphabet.length];
  return `VIS-${code}`;
}

async function countWaiting(db, table, today) {
  let count = 0;
  let startKey;
  do {
    const res = await db
      .query({
        TableName: table,
        IndexName: "GSI1",
        KeyConditionExpression: "GSI1PK = :pk",
        FilterExpression: "#st = :s",
        ExpressionAttributeNames: { "#st": "status" },
        ExpressionAttributeValues: { ":pk": `DEPT#${DEPT}#DATE#${today}#QUEUE`, ":s": "CHECKED_IN" },
        Select: "COUNT",
        ExclusiveStartKey: startKey,
      })
      .promise();
    count += res.Count || 0;
    startKey = res.LastEvaluatedKey;
  } while (startKey);
  return count;
}

async function nextQueueNumber(db, table, today) {
  const result = await db
    .update({
      TableName: table,
      Key: { PK: `DEPT#${DEPT}#DATE#${today}`, SK: "COUNTER" },
      UpdateExpression: "SET queueNumber = if_not_exists(queueNumber, :zero) + :inc",
      ExpressionAttributeValues: { ":zero": 0, ":inc": 1 },
      ReturnValues: "ALL_NEW",
    })
    .promise();
  return result.Attributes.queueNumber;
}

// Payment state a new visit starts in
function paymentFor(patientType, purposeFee) {
  if (patientType === "EMERGENCY") return { paymentStatus: "NOT_REQUIRED", feeDue: 0 };
  if (patientType === "NHIA" || patientType === "HMO") {
    return { paymentStatus: "PENDING_COVERAGE", feeDue: purposeFee };
  }
  return { paymentStatus: "PENDING_PAYMENT", feeDue: purposeFee };
}

// Creates today's visit for an ACTIVE patient file. Returns { conflict } when the patient
// already has an open visit today, otherwise { visit, ahead, estimate }.
async function createVisit(db, table, profile, o) {
  const purpose = (await loadPurposes(db, table))[o.purpose];
  const today = lagosDate();
  const timestamp = new Date().toISOString();

  const activeRes = await db
    .query({
      TableName: table,
      KeyConditionExpression: "PK = :pk AND begins_with(SK, :sk)",
      FilterExpression: "#st <> :done",
      ExpressionAttributeNames: { "#st": "status" },
      ExpressionAttributeValues: {
        ":pk": `DEPT#${DEPT}#DATE#${today}`,
        ":sk": `PATIENT#${profile.patientId}#`,
        ":done": "COMPLETED",
      },
    })
    .promise();
  if (activeRes.Items && activeRes.Items[0]) return { conflict: activeRes.Items[0] };

  const isEmergency = o.patientType === "EMERGENCY" || o.urgency === "EMERGENCY";
  const urgency = isEmergency ? "EMERGENCY" : "ROUTINE";
  const pay = paymentFor(o.patientType, purpose.fee);

  // Queue number only after the duplicate check, so rejections leave no gap
  const queueNumber = await nextQueueNumber(db, table, today);
  const ahead = isEmergency ? 0 : await countWaiting(db, table, today);

  let pathwayStage = "REGISTRATION";
  if (o.patientType === "NHIA" || o.patientType === "HMO") pathwayStage = "VERIFICATION";
  if (o.patientType === "EMERGENCY") pathwayStage = "TRIAGE";

  const pk = `DEPT#${DEPT}#DATE#${today}`;
  const sk = `PATIENT#${profile.patientId}#${timestamp}`;

  // Reserve a unique visit reference (what the patient shows the cashier)
  let visitRef = generateVisitRef();
  for (let i = 0; ; i++) {
    try {
      await db
        .put({
          TableName: table,
          Item: { PK: `VISIT#${visitRef}`, SK: "VISIT", encPK: pk, encSK: sk, cardNumber: profile.cardNumber, visitRef },
          ConditionExpression: "attribute_not_exists(PK)",
        })
        .promise();
      break;
    } catch (err) {
      if (err.code !== "ConditionalCheckFailedException" || i >= 4) throw err;
      visitRef = generateVisitRef();
    }
  }

  const encounter = {
    PK: pk,
    SK: sk,
    patientId: profile.patientId,
    cardNumber: profile.cardNumber,
    displayName: profile.displayName,
    phone: o.phone || (profile.phones && profile.phones[0]) || null,
    patientType: o.patientType,
    urgency,
    visitDept: DEPT,
    purpose: o.purpose,
    purposeLabel: purpose.label,
    visitReason: o.note || purpose.label,
    visitRef,
    source: o.source,
    idConfirmed: Boolean(profile.verified),
    paymentStatus: pay.paymentStatus,
    feeDue: pay.feeDue,
    recordFlag: profile.reviewStatus === "PENDING_REVIEW" ? "POSSIBLE_DUPLICATE" : undefined,
    currentStage: pathwayStage,
    status: "CHECKED_IN",
    queueNumber,
    queuePriority: isEmergency ? 0 : 1,
    queueSequence: timestamp,
    version: 1,
    createdAt: timestamp,
    lastUpdatedAt: timestamp,
    lastUpdatedBy: o.actorId || "PATIENT",
    createdBy: o.actorId || "PATIENT",
    ...(o.extra || {}),
    GSI1PK: `${pk}#QUEUE`,
    GSI1SK: `${isEmergency ? 0 : 1}#${timestamp}`,
  };
  await db.put({ TableName: table, Item: encounter }).promise();

  return { visit: encounter, ahead, estimate: estimateRange(ahead) };
}

// Payment states from which a patient may be called by the clinician. Encounters created
// before payment tracking existed have no paymentStatus and count as ready.
const READY_STATUSES = ["PAID", "COVERED", "WAIVED", "NOT_REQUIRED"];
const isReady = (item) => !item.paymentStatus || READY_STATUSES.includes(item.paymentStatus);

module.exports = { DEPT, PURPOSES, estimateRange, createVisit, READY_STATUSES, isReady, lagosDate, loadPurposes };
