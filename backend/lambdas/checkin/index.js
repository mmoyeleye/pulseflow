const { authorize, getActor } = require("./auth");
const { randomUUID } = require("crypto");
const { normalizePhone, normalizeCard, getProfile, addPhone } = require("./profile");
const { PURPOSES, createVisit } = require("./visitlib");
const AWS = require("aws-sdk");
const https = require("https");

// Reuse HTTPS connections to DynamoDB between calls
AWS.config.update({
  httpOptions: { agent: new https.Agent({ keepAlive: true, maxSockets: 50 }) },
});

const dynamodb = new AWS.DynamoDB.DocumentClient();
const ENCOUNTERS_TABLE = process.env.ENCOUNTERS_TABLE;
const AUDIT_TABLE = process.env.AUDIT_TABLE;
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

// A signed-in patient's coverage comes from their file, never from what they type
const patientTypeFor = (category) =>
  ({ SELF_PAY: "CASH", HMO: "HMO", NHIA: "NHIA", CORPORATE: "HMO" }[category] || "CASH");

function cleanNote(raw) {
  if (typeof raw !== "string") return "";
  const s = raw.trim().replace(/\s+/g, " ");
  return s.length <= 200 ? s : null;
}

// The patient file linked to the signed-in patient account (email pointer + owner check)
async function getPatientAccount(event) {
  const actor = getActor(event);
  if (!actor) return { error: respond(401, { error: "UNAUTHENTICATED", message: "Sign in required" }) };
  const email = String(actor.email || "").trim().toLowerCase();
  if (!email) {
    return { error: respond(401, { error: "EMAIL_REQUIRED", message: "Your account email is required" }) };
  }
  const notLinked = {
    error: respond(404, { error: "PROFILE_NOT_FOUND", message: "No patient profile is linked to this account" }),
  };
  const pointerRes = await dynamodb
    .query({
      TableName: ENCOUNTERS_TABLE,
      KeyConditionExpression: "PK = :pk",
      ExpressionAttributeValues: { ":pk": `EMAIL#${email}` },
      Limit: 1,
    })
    .promise();
  const pointer = pointerRes.Items && pointerRes.Items[0];
  if (!pointer) return notLinked;
  const profile = await getProfile(dynamodb, ENCOUNTERS_TABLE, pointer.cardNumber);
  if (!profile || profile.ownerId !== actor.id) return notLinked;
  return { actor, profile };
}

async function audit(actor, action, cardNumber, detail) {
  try {
    await dynamodb
      .put({
        TableName: AUDIT_TABLE,
        Item: {
          auditId: randomUUID(),
          at: new Date().toISOString(),
          actorId: actor.id,
          actorEmail: actor.email || null,
          action,
          cardNumber: cardNumber || null,
          detail,
        },
      })
      .promise();
  } catch (err) {
    console.error("AUDIT_WRITE_FAILED", action, err);
  }
}

// Routes sharing this function:
//   POST /checkin        reception (RECEPTION), card number + purpose
//   POST /patient/visit  a signed-in patient books a visit on their own file
exports.handler = async (event) => {
  try {
    const isPatient = event.resource === "/patient/visit";
    let actor;
    let account = null;
    if (isPatient) {
      account = await getPatientAccount(event);
      if (account.error) return account.error;
      actor = account.actor;
    } else {
      const auth = authorize(event, ["RECEPTION"], respond);
      if (auth.error) return auth.error;
      actor = auth.actor;
    }

    let body;
    try {
      body = JSON.parse(event.body || "{}");
    } catch (e) {
      return respond(400, { error: "INVALID_JSON", message: "Request body must be valid JSON" });
    }

    const purpose = body.purpose;
    if (!PURPOSES[purpose]) {
      return respond(400, {
        error: "INVALID_PURPOSE",
        message: `purpose must be one of: ${Object.keys(PURPOSES).join(", ")}`,
      });
    }

    // Optional extra detail; the old field name visitReason is still accepted
    const note = cleanNote(body.note !== undefined ? body.note : body.visitReason);
    if (note === null) {
      return respond(400, { error: "INVALID_NOTE", message: "Notes can be up to 200 characters" });
    }

    let profile;
    let patientType;
    let phone = null;
    if (isPatient) {
      profile = account.profile;
      // Patients cannot pick Emergency or their own coverage
      patientType = patientTypeFor(profile.category);
    } else {
      patientType = body.patientType;
      if (!PATIENT_TYPES.includes(patientType)) {
        return respond(400, {
          error: "INVALID_PATIENT_TYPE",
          message: `patientType must be one of: ${PATIENT_TYPES.join(", ")}`,
        });
      }
      if (body.phone) {
        phone = normalizePhone(body.phone);
        if (!phone) {
          return respond(400, {
            error: "INVALID_PHONE",
            message: "Enter a valid Nigerian mobile number, for example 08012345678",
          });
        }
      }
      if (!body.cardNumber) {
        return respond(400, {
          error: "CARD_REQUIRED",
          message: "Enter the patient's card number. New patients must be registered first.",
        });
      }
      const card = normalizeCard(body.cardNumber);
      profile = card ? await getProfile(dynamodb, ENCOUNTERS_TABLE, card) : null;
    }

    if (profile && profile.mergedInto) {
      // This file was merged into another one: the visit goes on the main file
      const main = await getProfile(dynamodb, ENCOUNTERS_TABLE, profile.mergedInto);
      if (main) profile = main;
    }
    if (!profile) {
      return respond(404, { error: "FILE_NOT_FOUND", message: "No patient file matches that card number" });
    }
    // Files from before the fee step have no fileStatus and count as active
    if ((profile.fileStatus || "ACTIVE") !== "ACTIVE") {
      return respond(409, {
        error: "FILE_NOT_ACTIVE",
        message: isPatient
          ? "Your file is not active yet. Pay the file-opening fee at the cashier with your registration reference first."
          : "The file-opening fee has not been recorded yet. Send the patient to the cashier.",
      });
    }
    if (phone) await addPhone(dynamodb, ENCOUNTERS_TABLE, profile, phone);

    const result = await createVisit(dynamodb, ENCOUNTERS_TABLE, profile, {
      patientType,
      urgency: isPatient ? undefined : body.urgency,
      purpose,
      note,
      phone,
      source: isPatient ? "PATIENT_ACCOUNT" : "RECEPTION",
      actorId: actor.id,
    });

    if (result.conflict) {
      return respond(409, {
        error: "DUPLICATE_CHECKIN",
        message: isPatient
          ? `You already have a visit today (queue #${result.conflict.queueNumber}).`
          : `This patient is already in today's queue (queue #${result.conflict.queueNumber})`,
        patientId: result.conflict.patientId,
        cardNumber: result.conflict.cardNumber,
        queueNumber: result.conflict.queueNumber,
        visitRef: result.conflict.visitRef || null,
      });
    }

    // Confirming an online pre-registration: reception has now seen the patient
    if (!isPatient && !profile.verified) {
      await dynamodb
        .update({
          TableName: ENCOUNTERS_TABLE,
          Key: { PK: `CARD#${profile.cardNumber}`, SK: "PROFILE" },
          UpdateExpression: "SET verified = :t, verifiedBy = :by, verifiedAt = :at",
          ExpressionAttributeValues: { ":t": true, ":by": actor.id, ":at": new Date().toISOString() },
        })
        .promise();
    }

    const v = result.visit;
    await audit(actor, "PATIENT_CHECKED_IN", v.cardNumber, {
      patientId: v.patientId,
      queueNumber: v.queueNumber,
      patientType,
      visitRef: v.visitRef,
      purpose: v.purpose,
      paymentStatus: v.paymentStatus,
      source: v.source,
    });
    console.log(`Checked in ${v.patientId} (card ${v.cardNumber}), queue #${v.queueNumber}`);

    let instructions;
    if (v.paymentStatus === "PENDING_PAYMENT") {
      instructions = "Come to the hospital and pay at the cashier with your visit reference. You can only be called after payment.";
    } else if (v.paymentStatus === "PENDING_COVERAGE") {
      instructions = "Come to the hospital. The verification desk will confirm your insurance cover. You can only be called after that.";
    } else {
      instructions = "Come to the hospital and wait to be called.";
    }

    return respond(201, {
      success: true,
      patientId: v.patientId,
      cardNumber: v.cardNumber,
      returningPatient: true,
      queueNumber: v.queueNumber,
      visitRef: v.visitRef,
      currentStage: v.currentStage,
      status: v.status,
      urgency: v.urgency,
      purposeLabel: v.purposeLabel,
      visitReason: v.visitReason,
      paymentStatus: v.paymentStatus,
      feeDue: v.feeDue,
      peopleAhead: result.ahead,
      estimatedWaitMinutes: result.estimate,
      instructions,
      message: `Checked in. Queue number: ${v.queueNumber}`,
    });
  } catch (error) {
    console.error("Error in CheckIn Lambda:", error);
    return respond(500, { error: "INTERNAL_ERROR", message: "Check-in failed, please try again" });
  }
};
