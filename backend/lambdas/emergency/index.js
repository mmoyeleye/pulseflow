const AWS = require("aws-sdk");
const { v4: uuidv4 } = require("uuid");
const crypto = require("crypto");
const { authorize } = require("./auth");
const { normalizePhone, normalizeCard, getProfile } = require("./profile");
const { createVisit, lagosDate } = require("./visitlib");

const dynamodb = new AWS.DynamoDB.DocumentClient();
const TABLE = process.env.ENCOUNTERS_TABLE;
const AUDIT_TABLE = process.env.AUDIT_TABLE;

const respond = (statusCode, body) => ({
  statusCode,
  headers: {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Content-Type,Authorization",
    "Content-Type": "application/json",
  },
  body: JSON.stringify(body),
});

async function audit(actor, action, cardNumber, detail) {
  try {
    await dynamodb
      .put({
        TableName: AUDIT_TABLE,
        Item: {
          auditId: uuidv4(),
          at: new Date().toISOString(),
          actorId: actor.id,
          actorEmail: actor.email || null,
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

function text(raw, min, max) {
  const s = typeof raw === "string" ? raw.trim().replace(/\s+/g, " ") : "";
  if (!s) return "";
  return s.length >= min && s.length <= max ? s : null;
}

function tempId() {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let code = "";
  for (const b of crypto.randomBytes(6)) code += alphabet[b % alphabet.length];
  return `TEMP-${code}`;
}

// POST /emergency   A patient arrives in an emergency and there is no file. A temporary visit
// goes straight into the queue (no payment, no file needed). The file is completed afterwards.
async function register(event, actor) {
  let body;
  try {
    body = JSON.parse(event.body || "{}");
  } catch (e) {
    return respond(400, { error: "INVALID_JSON", message: "Request body must be valid JSON" });
  }
  const description = text(body.description, 3, 200);
  if (!description) {
    return respond(400, {
      error: "DESCRIPTION_REQUIRED",
      message: "Describe the patient so staff can recognise them, for example: Unknown man, about 40, road accident",
    });
  }
  const name = text(body.name, 2, 100);
  if (name === null) return respond(400, { error: "INVALID_NAME", message: "Name must be 2 to 100 characters, or leave it empty" });
  let phone = null;
  if (body.phone) {
    phone = normalizePhone(body.phone);
    if (!phone) return respond(400, { error: "INVALID_PHONE", message: "Enter a valid Nigerian mobile number or leave it empty" });
  }
  const sex = ["MALE", "FEMALE", "OTHER"].includes(body.sex) ? body.sex : null;
  const approxAge = Number.isInteger(body.approxAge) && body.approxAge >= 0 && body.approxAge <= 120 ? body.approxAge : null;

  const patientId = tempId();
  const temp = {
    patientId,
    cardNumber: null,
    displayName: name || `Unknown patient (${patientId})`,
    phones: phone ? [phone] : [],
    verified: false,
  };
  const result = await createVisit(dynamodb, TABLE, temp, {
    patientType: "EMERGENCY",
    urgency: "EMERGENCY",
    purpose: "OTHER",
    note: description,
    phone,
    source: "EMERGENCY_TEMP",
    actorId: actor.id,
    extra: { isTemporary: true, tempId: patientId, tempSex: sex, tempApproxAge: approxAge },
  });
  const v = result.visit;
  await dynamodb
    .put({
      TableName: TABLE,
      Item: {
        PK: "TEMP#OPEN",
        SK: v.visitRef,
        visitRef: v.visitRef,
        tempId: patientId,
        displayName: temp.displayName,
        description,
        queueNumber: v.queueNumber,
        visitDate: lagosDate(),
        createdAt: v.createdAt,
        createdBy: actor.id,
      },
    })
    .promise();
  await audit(actor, "EMERGENCY_REGISTERED", null, { visitRef: v.visitRef, tempId: patientId, queueNumber: v.queueNumber, description });
  return respond(201, {
    success: true,
    visitRef: v.visitRef,
    tempId: patientId,
    queueNumber: v.queueNumber,
    message: `Emergency patient registered. Queue number ${v.queueNumber}. Complete the file when the patient is stable.`,
  });
}

// GET /emergency/open   Emergency visits that still have no patient file
async function listOpen() {
  const res = await dynamodb
    .query({
      TableName: TABLE,
      KeyConditionExpression: "PK = :pk",
      ExpressionAttributeValues: { ":pk": "TEMP#OPEN" },
    })
    .promise();
  const items = (res.Items || [])
    .map((i) => ({
      visitRef: i.visitRef,
      tempId: i.tempId,
      name: i.displayName,
      description: i.description,
      queueNumber: i.queueNumber,
      visitDate: i.visitDate,
      createdAt: i.createdAt,
    }))
    .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  return respond(200, { items });
}

// POST /emergency/{ref}/link   Attach the temporary visit to a real patient file, found by card
// number or registration reference. Everything moves in one transaction.
async function link(event, actor) {
  const ref = String((event.pathParameters && event.pathParameters.ref) || "").toUpperCase();
  let body;
  try {
    body = JSON.parse(event.body || "{}");
  } catch (e) {
    return respond(400, { error: "INVALID_JSON", message: "Request body must be valid JSON" });
  }

  const pointer = await dynamodb.get({ TableName: TABLE, Key: { PK: `VISIT#${ref}`, SK: "VISIT" } }).promise();
  if (!pointer.Item) return respond(404, { error: "VISIT_NOT_FOUND", message: "No visit matches that reference" });
  const oldKey = { PK: pointer.Item.encPK, SK: pointer.Item.encSK };
  const encRes = await dynamodb.get({ TableName: TABLE, Key: oldKey }).promise();
  const enc = encRes.Item;
  if (!enc) return respond(404, { error: "VISIT_NOT_FOUND", message: "No visit matches that reference" });
  if (!enc.isTemporary) {
    return respond(409, { error: "NOT_TEMPORARY", message: "This visit is already linked to a patient file" });
  }

  // Find the file by card number, or by registration reference (a new file's card stays hidden until the fee)
  let card = body.cardNumber ? normalizeCard(body.cardNumber) : null;
  if (!card && typeof body.registrationRef === "string") {
    const r = await dynamodb
      .get({ TableName: TABLE, Key: { PK: `REF#${body.registrationRef.trim().toUpperCase()}`, SK: "REF" } })
      .promise();
    card = r.Item ? r.Item.cardNumber : null;
  }
  if (!card) {
    return respond(400, { error: "FILE_REQUIRED", message: "Enter the patient's card number or registration reference" });
  }
  let profile = await getProfile(dynamodb, TABLE, card);
  if (profile && profile.mergedInto) {
    const main = await getProfile(dynamodb, TABLE, profile.mergedInto);
    if (main) profile = main;
  }
  if (!profile) return respond(404, { error: "FILE_NOT_FOUND", message: "No patient file matches that card number or reference" });

  // The patient must not already have a visit on the same day
  const dup = await dynamodb
    .query({
      TableName: TABLE,
      KeyConditionExpression: "PK = :pk AND begins_with(SK, :sk)",
      ExpressionAttributeValues: { ":pk": enc.PK, ":sk": `PATIENT#${profile.patientId}#` },
    })
    .promise();
  if (dup.Items && dup.Items.length > 0) {
    return respond(409, {
      error: "PATIENT_ALREADY_HAS_VISIT",
      message: "That file already has a visit on the same day. Ask a supervisor to resolve it.",
    });
  }

  const now = new Date().toISOString();
  const timePart = String(enc.SK).split("#").slice(2).join("#");
  const newItem = {
    ...enc,
    SK: `PATIENT#${profile.patientId}#${timePart}`,
    patientId: profile.patientId,
    cardNumber: profile.cardNumber,
    displayName: profile.displayName,
    phone: (profile.phones && profile.phones[0]) || enc.phone || null,
    isTemporary: false,
    tempId: enc.tempId,
    linkedAt: now,
    linkedBy: actor.id,
    idConfirmed: Boolean(profile.verified),
    recordFlag: profile.reviewStatus === "PENDING_REVIEW" ? "POSSIBLE_DUPLICATE" : undefined,
    lastUpdatedAt: now,
    lastUpdatedBy: actor.id,
    version: (enc.version || 1) + 1,
  };
  delete newItem.tempSex;
  delete newItem.tempApproxAge;
  Object.keys(newItem).forEach((k) => newItem[k] === undefined && delete newItem[k]);

  try {
    await dynamodb
      .transactWrite({
        TransactItems: [
          { Put: { TableName: TABLE, Item: newItem, ConditionExpression: "attribute_not_exists(PK)" } },
          { Delete: { TableName: TABLE, Key: oldKey, ConditionExpression: "version = :v", ExpressionAttributeValues: { ":v": enc.version } } },
          {
            Update: {
              TableName: TABLE,
              Key: { PK: `VISIT#${ref}`, SK: "VISIT" },
              UpdateExpression: "SET encSK = :sk, cardNumber = :c",
              ExpressionAttributeValues: { ":sk": newItem.SK, ":c": profile.cardNumber },
            },
          },
          { Delete: { TableName: TABLE, Key: { PK: "TEMP#OPEN", SK: ref } } },
        ],
      })
      .promise();
  } catch (err) {
    if (err.code === "TransactionCanceledException") {
      return respond(409, {
        error: "VISIT_CHANGED",
        message: "This visit changed while you were linking it (for example, the patient was just called). Reload and try again.",
      });
    }
    throw err;
  }

  await audit(actor, "EMERGENCY_LINKED", profile.cardNumber, {
    visitRef: ref,
    tempId: enc.tempId,
    cardNumber: profile.cardNumber,
    fileStatus: profile.fileStatus || "ACTIVE",
  });
  return respond(200, {
    success: true,
    visitRef: ref,
    cardNumber: (profile.fileStatus || "ACTIVE") === "ACTIVE" ? profile.cardNumber : null,
    name: profile.displayName,
    fileStatus: profile.fileStatus || "ACTIVE",
    message:
      (profile.fileStatus || "ACTIVE") === "ACTIVE"
        ? `Visit linked to ${profile.displayName}'s file.`
        : `Visit linked to ${profile.displayName}'s file. The file-opening fee is still due at the cashier.`,
  });
}

// Routes:
//   POST /emergency              RECEPTION, CLINICIAN
//   GET  /emergency/open         RECEPTION, CLINICIAN, RECORDS
//   POST /emergency/{ref}/link   RECEPTION, RECORDS
exports.handler = async (event) => {
  try {
    if (event.resource === "/emergency") {
      const auth = authorize(event, ["RECEPTION", "CLINICIAN"], respond);
      if (auth.error) return auth.error;
      return await register(event, auth.actor);
    }
    if (event.resource === "/emergency/open") {
      const auth = authorize(event, ["RECEPTION", "CLINICIAN", "RECORDS"], respond);
      if (auth.error) return auth.error;
      return await listOpen();
    }
    if (event.resource === "/emergency/{ref}/link") {
      const auth = authorize(event, ["RECEPTION", "RECORDS"], respond);
      if (auth.error) return auth.error;
      return await link(event, auth.actor);
    }
    return respond(404, { error: "NOT_FOUND", message: "Unknown route" });
  } catch (error) {
    console.error("Error in Emergency Lambda:", error);
    return respond(500, { error: "INTERNAL_ERROR", message: "Request failed, please try again" });
  }
};
