const AWS = require("aws-sdk");
const { v4: uuidv4 } = require("uuid");
const { authorize } = require("./auth");
const { normalizeCard, getProfile } = require("./profile");
const { PURPOSES, createVisit, loadPurposes } = require("./visitlib");
const { validatePinFormat, hashPin, verifyPin } = require("./pin");

const dynamodb = new AWS.DynamoDB.DocumentClient();
const TABLE = process.env.ENCOUNTERS_TABLE;
const AUDIT_TABLE = process.env.AUDIT_TABLE;

const MAX_PIN_FAILURES = 5;
const LOCK_MINUTES = 15;

const respond = (statusCode, body) => ({
  statusCode,
  headers: {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Content-Type,Authorization",
    "Content-Type": "application/json",
  },
  body: JSON.stringify(body),
});

const parse = (event) => {
  try {
    return JSON.parse(event.body || "{}");
  } catch (e) {
    return null;
  }
};

async function audit(actor, action, cardNumber, detail) {
  try {
    await dynamodb
      .put({
        TableName: AUDIT_TABLE,
        Item: {
          auditId: uuidv4(),
          at: new Date().toISOString(),
          actorId: actor ? actor.id : "PUBLIC",
          actorEmail: actor ? actor.email : null,
          action,
          cardNumber: cardNumber || null,
          detail: detail || null,
        },
      })
      .promise();
  } catch (err) {
    console.error("AUDIT_WRITE_FAILED", action, err);
  }
}

const patientTypeFor = (category) =>
  ({ SELF_PAY: "CASH", HMO: "HMO", NHIA: "NHIA", CORPORATE: "HMO" }[category] || "CASH");

// GET /visit-types   public list of purposes and the fees in force now
async function visitTypes() {
  const purposes = await loadPurposes(dynamodb, TABLE);
  return respond(200, {
    purposes: Object.entries(purposes).map(([key, p]) => ({ key, label: p.label, fee: p.fee })),
  });
}

// GET /config/fees  (any staff)   and   POST /config/fees  (supervisor only)
async function feeConfig(event) {
  if (event.httpMethod === "POST") {
    const auth = authorize(event, [], respond); // an empty role list means supervisor only
    if (auth.error) return auth.error;
    const body = parse(event);
    if (body === null || !body.fees || typeof body.fees !== "object") {
      return respond(400, { error: "INVALID_BODY", message: "Send { fees: { PURPOSE_KEY: amount } }" });
    }
    const current = await loadPurposes(dynamodb, TABLE);
    const fees = {};
    for (const key of Object.keys(PURPOSES)) {
      const v = body.fees[key] === undefined ? current[key].fee : body.fees[key];
      if (!Number.isInteger(v) || v < 0 || v > 1000000) {
        return respond(400, { error: "INVALID_FEE", message: `${PURPOSES[key].label}: enter a whole number of naira from 0 to 1,000,000` });
      }
      fees[key] = v;
    }
    const changes = {};
    for (const key of Object.keys(fees)) if (fees[key] !== current[key].fee) changes[key] = { from: current[key].fee, to: fees[key] };
    if (Object.keys(changes).length === 0) return respond(200, { success: true, unchanged: true });
    await dynamodb
      .put({
        TableName: TABLE,
        Item: { PK: "CONFIG#FEES", SK: "CONFIG", fees, updatedAt: new Date().toISOString(), updatedBy: auth.actor.id },
      })
      .promise();
    await audit(auth.actor, "FEES_UPDATED", null, { changes });
    return respond(200, { success: true, changes });
  }
  const auth = authorize(event, ["RECEPTION", "CASHIER", "VERIFICATION", "CLINICIAN", "RECORDS"], respond);
  if (auth.error) return auth.error;
  return visitTypes();
}

// POST /pin/set   public. Proof is the registration reference + date of birth. Only for a file
// that is active and has been confirmed in person, and only when no PIN exists yet.
async function setPin(event) {
  const body = parse(event);
  if (body === null) return respond(400, { error: "INVALID_JSON", message: "Request body must be valid JSON" });
  const notFound = respond(404, { error: "NOT_FOUND", message: "We could not find a match. Check the reference and date of birth." });

  const ref = typeof body.registrationRef === "string" ? body.registrationRef.trim().toUpperCase() : "";
  if (!/^REG-[A-Z0-9]{6}$/.test(ref) || typeof body.dob !== "string") return notFound;
  const pointer = await dynamodb.get({ TableName: TABLE, Key: { PK: `REF#${ref}`, SK: "REF" } }).promise();
  if (!pointer.Item) return notFound;
  const profile = await getProfile(dynamodb, TABLE, pointer.Item.cardNumber);
  if (!profile || profile.dob !== body.dob) return notFound;

  if ((profile.fileStatus || "ACTIVE") !== "ACTIVE") {
    return respond(409, { error: "FILE_NOT_ACTIVE", message: "Your file is not active yet. Pay the file-opening fee at the cashier first." });
  }
  if (!profile.verified) {
    return respond(409, {
      error: "NOT_VERIFIED",
      message: "Please visit reception once so they can confirm your identity. After that you can set a PIN and book visits from your phone.",
    });
  }
  if (profile.pinHash) {
    return respond(409, { error: "PIN_ALREADY_SET", message: "A PIN is already set. To change it, ask reception to reset it." });
  }
  const problem = validatePinFormat(body.pin);
  if (problem) return respond(400, { error: "INVALID_PIN", message: problem });

  const { pinHash, pinSalt } = hashPin(body.pin);
  try {
    await dynamodb
      .update({
        TableName: TABLE,
        Key: { PK: `CARD#${profile.cardNumber}`, SK: "PROFILE" },
        UpdateExpression: "SET pinHash = :h, pinSalt = :s, pinSetAt = :at, failedPins = :zero",
        ConditionExpression: "attribute_not_exists(pinHash)",
        ExpressionAttributeValues: { ":h": pinHash, ":s": pinSalt, ":at": new Date().toISOString(), ":zero": 0 },
      })
      .promise();
  } catch (err) {
    if (err.code === "ConditionalCheckFailedException") {
      return respond(409, { error: "PIN_ALREADY_SET", message: "A PIN is already set. To change it, ask reception to reset it." });
    }
    throw err;
  }
  await audit(null, "PIN_SET", profile.cardNumber, {});
  return respond(200, { success: true });
}

// Staff (RECEPTION): clear a patient's PIN after checking their identity in person.
// The patient then sets a new one with their registration reference and date of birth.
async function resetPin(event) {
  const auth = authorize(event, ["RECEPTION"], respond);
  if (auth.error) return auth.error;
  const card = normalizeCard(event.pathParameters && event.pathParameters.id);
  const profile = card ? await getProfile(dynamodb, TABLE, card) : null;
  if (!profile) return respond(404, { error: "FILE_NOT_FOUND", message: "No patient file matches that card number" });
  await dynamodb
    .update({
      TableName: TABLE,
      Key: { PK: `CARD#${card}`, SK: "PROFILE" },
      UpdateExpression: "SET failedPins = :zero, pinResetAt = :at REMOVE pinHash, pinSalt, lockedUntil",
      ExpressionAttributeValues: { ":zero": 0, ":at": new Date().toISOString() },
    })
    .promise();
  await audit(auth.actor, "PIN_RESET", card, {});
  return respond(200, { success: true, message: "PIN cleared. The patient can set a new one from My file." });
}

// POST /visits   public. Card number + PIN, then the purpose of the visit.
async function bookVisit(event) {
  const body = parse(event);
  if (body === null) return respond(400, { error: "INVALID_JSON", message: "Request body must be valid JSON" });

  // One message for every failure, so nobody can tell whether a card number exists
  const denied = respond(401, { error: "INVALID_CREDENTIALS", message: "Card number or PIN is incorrect" });

  const card = normalizeCard(body.cardNumber);
  if (!card || typeof body.pin !== "string") return denied;
  let profile = await getProfile(dynamodb, TABLE, card);
  if (!profile) return denied;
  if (profile.mergedInto) {
    const main = await getProfile(dynamodb, TABLE, profile.mergedInto);
    if (main) profile = main;
  }

  if (profile.lockedUntil && profile.lockedUntil > new Date().toISOString()) {
    return respond(429, {
      error: "LOCKED",
      message: `Too many wrong PINs. Try again in ${LOCK_MINUTES} minutes, or ask reception.`,
    });
  }
  if (!profile.pinHash) {
    return respond(409, {
      error: "NO_PIN",
      message: "You have not set a PIN yet. Use My file to set one, or ask reception to book your visit.",
    });
  }

  if (!verifyPin(body.pin, profile.pinSalt, profile.pinHash)) {
    const res = await dynamodb
      .update({
        TableName: TABLE,
        Key: { PK: `CARD#${profile.cardNumber}`, SK: "PROFILE" },
        UpdateExpression: "SET failedPins = if_not_exists(failedPins, :zero) + :inc",
        ExpressionAttributeValues: { ":zero": 0, ":inc": 1 },
        ReturnValues: "ALL_NEW",
      })
      .promise();
    if (res.Attributes.failedPins >= MAX_PIN_FAILURES) {
      const until = new Date(Date.now() + LOCK_MINUTES * 60 * 1000).toISOString();
      await dynamodb
        .update({
          TableName: TABLE,
          Key: { PK: `CARD#${profile.cardNumber}`, SK: "PROFILE" },
          UpdateExpression: "SET lockedUntil = :until, failedPins = :zero",
          ExpressionAttributeValues: { ":until": until, ":zero": 0 },
        })
        .promise();
      await audit(null, "PIN_LOCKED", profile.cardNumber, { until });
    }
    return denied;
  }
  if (profile.failedPins) {
    await dynamodb
      .update({
        TableName: TABLE,
        Key: { PK: `CARD#${profile.cardNumber}`, SK: "PROFILE" },
        UpdateExpression: "SET failedPins = :zero",
        ExpressionAttributeValues: { ":zero": 0 },
      })
      .promise();
  }

  if ((profile.fileStatus || "ACTIVE") !== "ACTIVE" || !profile.verified) {
    return respond(409, { error: "FILE_NOT_READY", message: "Please visit reception to finish setting up your file." });
  }
  if (!PURPOSES[body.purpose]) {
    return respond(400, { error: "INVALID_PURPOSE", message: "Choose the purpose of your visit" });
  }
  const note = typeof body.note === "string" ? body.note.trim().replace(/\s+/g, " ") : "";
  if (note.length > 200) return respond(400, { error: "INVALID_NOTE", message: "Notes can be up to 200 characters" });

  const result = await createVisit(dynamodb, TABLE, profile, {
    patientType: patientTypeFor(profile.category), // a patient cannot choose Emergency online
    purpose: body.purpose,
    note,
    source: "REMOTE",
    actorId: "PATIENT",
  });

  if (result.conflict) {
    return respond(409, {
      error: "DUPLICATE_VISIT",
      message: `You already have a visit today (queue #${result.conflict.queueNumber}).`,
      visitRef: result.conflict.visitRef || null,
      queueNumber: result.conflict.queueNumber,
    });
  }

  const v = result.visit;
  await audit(null, "VISIT_BOOKED", v.cardNumber, { visitRef: v.visitRef, purpose: v.purpose });
  return respond(201, {
    success: true,
    visitRef: v.visitRef,
    queueNumber: v.queueNumber,
    purposeLabel: v.purposeLabel,
    paymentStatus: v.paymentStatus,
    feeDue: v.feeDue,
    peopleAhead: result.ahead,
    estimatedWaitMinutes: result.estimate,
    instructions:
      v.paymentStatus === "PENDING_COVERAGE"
        ? "Come to the hospital with your insurance card. Go to the verification desk first, then wait to be called."
        : v.paymentStatus === "PENDING_PAYMENT"
          ? "Come to the hospital and pay at the cashier with your visit reference. You can only be called after payment."
          : "Come to the hospital and wait to be called.",
  });
}

exports.handler = async (event) => {
  try {
    switch (event.resource) {
      case "/visit-types":
        return await visitTypes();
      case "/config/fees":
        return await feeConfig(event);
      case "/pin/set":
        return await setPin(event);
      case "/visits":
        return await bookVisit(event);
      case "/patients/{id}/reset-pin":
        return await resetPin(event);
      default:
        return respond(404, { error: "NOT_FOUND", message: "Unknown route" });
    }
  } catch (error) {
    console.error("Error in PatientBooking Lambda:", error);
    return respond(500, { error: "INTERNAL_ERROR", message: "Request failed, please try again" });
  }
};
