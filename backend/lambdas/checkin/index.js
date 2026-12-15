const { authorize } = require("./auth");
const { randomUUID } = require("crypto");
const {
  normalizePhone,
  normalizeCard,
  getProfile,
  addPhone,
} = require("./profile");
const AWS = require("aws-sdk");
const https = require("https");

// Reuse HTTPS connections to DynamoDB between calls
AWS.config.update({
  httpOptions: { agent: new https.Agent({ keepAlive: true, maxSockets: 50 }) },
});

const dynamodb = new AWS.DynamoDB.DocumentClient();
const ENCOUNTERS_TABLE = process.env.ENCOUNTERS_TABLE;
const AUDIT_TABLE = process.env.AUDIT_TABLE;
const DEPT = "GOPD";
const PATIENT_TYPES = ["CASH", "NHIA", "HMO", "EMERGENCY"];

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET,POST,PATCH,DELETE,OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type,Authorization",
  "Content-Type": "application/json",
};

const respond = (statusCode, body) => ({
  statusCode,
  headers: corsHeaders,
  body: JSON.stringify(body),
});

function normalizeReason(raw) {
  if (typeof raw !== "string") return null;
  const reason = raw.trim().replace(/\s+/g, " ");
  if (reason.length < 3 || reason.length > 200) return null;
  return reason;
}

exports.handler = async (event) => {
  try {
    const auth = authorize(event, ["RECEPTION"], respond);
    if (auth.error) return auth.error;
    const actor = auth.actor;

    let body;
    try {
      body = JSON.parse(event.body || "{}");
    } catch (e) {
      return respond(400, {
        error: "INVALID_JSON",
        message: "Request body must be valid JSON",
      });
    }

    const patientType = body.patientType;
    if (!PATIENT_TYPES.includes(patientType)) {
      return respond(400, {
        error: "INVALID_PATIENT_TYPE",
        message: `patientType must be one of: ${PATIENT_TYPES.join(", ")}`,
      });
    }

    const visitReason = normalizeReason(body.visitReason);
    if (!visitReason) {
      return respond(400, {
        error: "INVALID_VISIT_REASON",
        message: "Enter the reason for the visit (3 to 200 characters)",
      });
    }

    // Phone is optional when a card number is given, but must be valid if present
    let phone = null;
    if (body.phone) {
      phone = normalizePhone(body.phone);
      if (!phone) {
        return respond(400, {
          error: "INVALID_PHONE",
          message: "Enter a valid Nigerian mobile number, for example 08012345678",
        });
      }
    }

    // ---- The patient file must already exist (register new patients first) ----
    if (!body.cardNumber) {
      return respond(400, {
        error: "CARD_REQUIRED",
        message: "Enter the patient's card number. New patients must be registered first.",
      });
    }
    const card = normalizeCard(body.cardNumber);
    let profile = card ? await getProfile(dynamodb, ENCOUNTERS_TABLE, card) : null;
    if (profile && profile.mergedInto) {
      // This file was merged into another one: the visit goes on the main file
      const main = await getProfile(dynamodb, ENCOUNTERS_TABLE, profile.mergedInto);
      if (main) profile = main;
    }
    if (!profile) {
      return respond(404, {
        error: "FILE_NOT_FOUND",
        message: "No patient file matches that card number",
      });
    }
    // Files from before the fee step have no fileStatus and count as active
    if ((profile.fileStatus || "ACTIVE") !== "ACTIVE") {
      return respond(409, {
        error: "FILE_NOT_ACTIVE",
        message: "The file-opening fee has not been recorded yet. Send the patient to the cashier.",
      });
    }
    if (phone) await addPhone(dynamodb, ENCOUNTERS_TABLE, profile, phone);

    const today = new Date().toISOString().split("T")[0];
    const timestamp = new Date().toISOString();

    // ---- One active visit per patient per day ----
    const activeRes = await dynamodb
      .query({
        TableName: ENCOUNTERS_TABLE,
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
    const active = activeRes.Items && activeRes.Items[0];
    if (active) {
      return respond(409, {
        error: "DUPLICATE_CHECKIN",
        message: `This patient is already in today's queue (queue #${active.queueNumber})`,
        patientId: active.patientId,
        cardNumber: active.cardNumber,
        queueNumber: active.queueNumber,
      });
    }

    // Confirming an online pre-registration: reception has now seen the patient
    if (!profile.verified) {
      await dynamodb
        .update({
          TableName: ENCOUNTERS_TABLE,
          Key: { PK: `CARD#${profile.cardNumber}`, SK: "PROFILE" },
          UpdateExpression: "SET verified = :t, verifiedBy = :by, verifiedAt = :at",
          ExpressionAttributeValues: { ":t": true, ":by": actor.id, ":at": timestamp },
        })
        .promise();
    }

    const isEmergency =
      patientType === "EMERGENCY" || body.urgency === "EMERGENCY";
    const urgency = isEmergency ? "EMERGENCY" : "ROUTINE";

    // Queue number is taken only after the duplicate check, so rejections leave no gap
    const queueNumber = await getNextQueueNumber(today);

    let pathwayStage = "REGISTRATION";
    if (patientType === "NHIA" || patientType === "HMO") pathwayStage = "VERIFICATION";
    if (patientType === "EMERGENCY") pathwayStage = "TRIAGE";

    const encounter = {
      PK: `DEPT#${DEPT}#DATE#${today}`,
      SK: `PATIENT#${profile.patientId}#${timestamp}`,
      patientId: profile.patientId,
      cardNumber: profile.cardNumber,
      displayName: profile.displayName,
      phone: phone || (profile.phones && profile.phones[0]) || null,
      patientType,
      urgency,
      recordFlag: profile.reviewStatus === "PENDING_REVIEW" ? "POSSIBLE_DUPLICATE" : undefined,
      visitDept: DEPT,
      visitReason,
      currentStage: pathwayStage,
      status: "CHECKED_IN",
      queueNumber,
      queuePriority: isEmergency ? 0 : 1,
      queueSequence: timestamp,
      version: 1,
      createdAt: timestamp,
      lastUpdatedAt: timestamp,
      lastUpdatedBy: actor.id,
      createdBy: actor.id,
      GSI1PK: `DEPT#${DEPT}#DATE#${today}#QUEUE`,
      GSI1SK: `${isEmergency ? 0 : 1}#${timestamp}`,
    };

    await dynamodb
      .put({ TableName: ENCOUNTERS_TABLE, Item: encounter })
      .promise();

    await dynamodb
      .put({
        TableName: AUDIT_TABLE,
        Item: {
          auditId: randomUUID(),
          at: timestamp,
          actorId: actor.id,
          actorEmail: actor.email,
          action: "PATIENT_CHECKED_IN",
          cardNumber: profile.cardNumber,
          detail: { patientId: profile.patientId, queueNumber, patientType },
        },
      })
      .promise();

    console.log(
      `Checked in ${profile.patientId} (card ${profile.cardNumber}), queue #${queueNumber}`,
    );

    return respond(201, {
      success: true,
      patientId: profile.patientId,
      cardNumber: profile.cardNumber,
      returningPatient: true,
      queueNumber,
      currentStage: pathwayStage,
      status: "CHECKED_IN",
      urgency,
      visitReason,
      message: `Checked in. Queue number: ${queueNumber}`,
    });
  } catch (error) {
    console.error("Error in CheckIn Lambda:", error);
    return respond(500, {
      error: "INTERNAL_ERROR",
      message: "Check-in failed, please try again",
    });
  }
};

async function getNextQueueNumber(today) {
  const result = await dynamodb
    .update({
      TableName: ENCOUNTERS_TABLE,
      Key: { PK: `DEPT#${DEPT}#DATE#${today}`, SK: "COUNTER" },
      UpdateExpression: "SET queueNumber = if_not_exists(queueNumber, :zero) + :inc",
      ExpressionAttributeValues: { ":zero": 0, ":inc": 1 },
      ReturnValues: "ALL_NEW",
    })
    .promise();
  return result.Attributes.queueNumber;
}
