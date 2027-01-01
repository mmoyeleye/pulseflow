const AWS = require("aws-sdk");
const { authorize, getActor } = require("./auth");
const reg = require("./registration");
const { blindIndex } = require("./fieldcrypto");
const { getProfile } = require("./profile");

const dynamodb = new AWS.DynamoDB.DocumentClient();
const ENCOUNTERS_TABLE = process.env.ENCOUNTERS_TABLE;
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

// Public: a patient checks their file with the registration reference and date of birth.
// Once the cashier has recorded payment (or an exemption) the card number is shown.
async function fileStatus(event) {
  let body;
  try {
    body = JSON.parse(event.body || "{}");
  } catch (e) {
    return respond(400, { error: "INVALID_JSON", message: "Request body must be valid JSON" });
  }
  const notFound = respond(404, {
    error: "NOT_FOUND",
    message: "We could not find a match. Check the reference and date of birth.",
  });
  const ref = typeof body.registrationRef === "string" ? body.registrationRef.trim().toUpperCase() : "";
  if (!/^REG-[A-Z0-9]{6}$/.test(ref) || typeof body.dob !== "string") return notFound;

  const pointer = await dynamodb
    .get({ TableName: ENCOUNTERS_TABLE, Key: { PK: `REF#${ref}`, SK: "REF" } })
    .promise();
  if (!pointer.Item) return notFound;
  const profile = await getProfile(dynamodb, ENCOUNTERS_TABLE, pointer.Item.cardNumber);
  if (!profile || profile.dob !== body.dob) return notFound;

  const status = profile.fileStatus || "ACTIVE";
  return respond(200, {
    fileStatus: status,
    feeDue: profile.feeDue || 0,
    feeStatus: profile.fee ? profile.fee.status : "UNPAID",
    cardNumber: status === "ACTIVE" ? profile.cardNumber : null,
  });
}

async function getPatientAccount(event) {
  const patient = getActor(event);
  if (!patient) return respond(401, { error: "UNAUTHENTICATED", message: "Sign in required" });
  const email = String(patient.email || "").trim().toLowerCase();
  if (!email) return respond(401, { error: "EMAIL_REQUIRED", message: "Your account email is required" });

  const pointerRes = await dynamodb
    .query({
      TableName: ENCOUNTERS_TABLE,
      KeyConditionExpression: "PK = :pk",
      ExpressionAttributeValues: { ":pk": `EMAIL#${email}` },
      Limit: 1,
    })
    .promise();
  const pointer = pointerRes.Items && pointerRes.Items[0];
  if (!pointer) return respond(404, { error: "PROFILE_NOT_FOUND", message: "No patient profile is linked to this email" });

  const profileRes = await dynamodb
    .get({
      TableName: ENCOUNTERS_TABLE,
      Key: { PK: `CARD#${pointer.cardNumber}`, SK: "PROFILE" },
    })
    .promise();
  const profile = profileRes.Item;
  if (!profile || profile.ownerId !== patient.id) {
    return respond(404, { error: "PROFILE_NOT_FOUND", message: "No patient profile is linked to this account" });
  }
  return { patient, profile };
}

async function patientProfile(event) {
  try {
    const account = await getPatientAccount(event);
    if (account.statusCode) return account;
    const { profile } = account;
    return respond(200, {
      profile: {
        id: profile.patientId,
        cardNumber: profile.fileStatus === "ACTIVE" ? profile.cardNumber : null,
        registrationRef: profile.registrationRef,
        name: profile.displayName,
        email: profile.ownerEmail || profile.email || null,
        dob: profile.dob,
        sex: profile.sex,
        phone: profile.phones && profile.phones[0],
        address: profile.address,
        occupation: profile.occupation || null,
        category: profile.category,
        fileStatus: profile.fileStatus,
        feeStatus: profile.fee ? profile.fee.status : "UNPAID",
        feeDue: profile.feeDue || 0,
        createdAt: profile.createdAt,
      },
    });
  } catch (error) {
    console.error("PatientProfile:", error);
    return respond(500, { error: "INTERNAL_ERROR", message: "Could not load your profile" });
  }
}

// Staff-only events (duplicate reviews, voids, PIN locks) are not shown to the patient
const PATIENT_VISIBLE = [
  "PROFILE_CREATED", "FILE_FEE_PAID", "FILE_FEE_EXEMPTED", "PATIENT_CHECKED_IN",
  "PATIENT_CALLED", "VISIT_COMPLETED", "VISIT_FEE_PAID", "VISIT_COVERAGE_CONFIRMED",
  "VISIT_FEE_WAIVED", "VISIT_BOOKED", "PIN_SET",
];

async function scanAll(tableName, params) {
  const items = [];
  let lastKey;
  do {
    const res = await dynamodb.scan({ TableName: tableName, ...params, ExclusiveStartKey: lastKey }).promise();
    items.push(...(res.Items || []));
    lastKey = res.LastEvaluatedKey;
  } while (lastKey);
  return items;
}

async function patientHistory(event) {
  try {
    const account = await getPatientAccount(event);
    if (account.statusCode) return account;
    const { profile } = account;

    const visits = await scanAll(ENCOUNTERS_TABLE, {
      // Only visit records: not the patient profile or pointer items, which carry patientId too
      FilterExpression: "patientId = :patientId AND begins_with(PK, :dept) AND begins_with(SK, :visit)",
      ExpressionAttributeValues: { ":patientId": profile.patientId, ":dept": "DEPT#", ":visit": "PATIENT#" },
      ProjectionExpression: "patientId, cardNumber, displayName, patientType, urgency, queueNumber, currentStage, #st, createdAt, lastUpdatedAt, visitRef, purposeLabel, paymentStatus, feeDue",
      ExpressionAttributeNames: { "#st": "status" },
    });

    // "action" and "at" are DynamoDB reserved words, so they must be aliased. The activity
    // list is a bonus: if it fails, the visits still load.
    let audit = [];
    try {
      audit = await scanAll(AUDIT_TABLE, {
        FilterExpression: "cardNumber = :cardNumber",
        ExpressionAttributeValues: { ":cardNumber": profile.cardNumber },
        ProjectionExpression: "auditId, #at, actorId, #action, cardNumber, #detail",
        ExpressionAttributeNames: { "#at": "at", "#action": "action", "#detail": "detail" },
      });
    } catch (auditError) {
      console.error("PatientHistory audit read failed:", auditError);
    }

    visits.sort((a, b) => String(b.createdAt || "").localeCompare(String(a.createdAt || "")));
    audit.sort((a, b) => String(b.at || "").localeCompare(String(a.at || "")));

    return respond(200, {
      visits,
      audit: audit.filter((item) => PATIENT_VISIBLE.includes(item.action)).map((item) => ({
        id: item.auditId,
        at: item.at,
        action: item.action,
        detail: item.detail || null,
      })),
    });
  } catch (error) {
    console.error("PatientHistory:", error);
    return respond(500, { error: "INTERNAL_ERROR", message: "Could not load your history" });
  }
}

// Routes sharing this function:
//   POST /register/status  public, check the file and collect the card number after payment
//   POST /register  public, a patient opens their own file (unverified until reception sees them)
//   POST /patients  staff (RECEPTION), registration at the desk; shows duplicate candidates
exports.handler = async (event) => {
  try {
    if (event.resource === "/register/status") return await fileStatus(event);
    if (event.resource === "/patient/profile") return await patientProfile(event);
    if (event.resource === "/patient/history") return await patientHistory(event);
    const isStaff = event.resource === "/patients";
    let actor = null;
    if (isStaff) {
      const auth = authorize(event, ["RECEPTION"], respond);
      if (auth.error) return auth.error;
      actor = auth.actor;
    } else {
      actor = getActor(event);
      if (!actor) return respond(401, { error: "UNAUTHENTICATED", message: "Sign in required" });
    }

    let body;
    try {
      body = JSON.parse(event.body || "{}");
    } catch (e) {
      return respond(400, { error: "INVALID_JSON", message: "Request body must be valid JSON" });
    }

    const { errors, value } = reg.validate(body, !isStaff);
    if (Object.keys(errors).length > 0) {
      return respond(400, {
        error: "VALIDATION_FAILED",
        message: "Some details need attention",
        fields: errors,
      });
    }
    if (!isStaff) {
      const accountEmail = String(actor.email || "").trim().toLowerCase();
      if (!accountEmail || accountEmail !== value.email) {
        return respond(403, {
          error: "EMAIL_MISMATCH",
          message: "The profile email must match your signed-in email",
        });
      }
    }

    const ninHash = value.nin ? await blindIndex(value.nin) : null;
    const candidates = await reg.findCandidates(dynamodb, ENCOUNTERS_TABLE, value, ninHash);

    // Strong match: almost certainly the same person. No second file is created.
    const strong = candidates.filter((c) => c.strong);
    if (strong.length > 0) {
      if (!isStaff) {
        // Never show other people's records to the public
        return respond(409, {
          error: "FILE_EXISTS",
          message: "You already have a patient file. Use your card number when you visit. If you have lost it, ask reception.",
        });
      }
      return respond(409, {
        error: "FILE_EXISTS",
        message: "This patient already has a file. Use the card number below.",
        candidates: strong,
      });
    }

    // Possible match: create the file anyway and flag it for review in the background
    const possibleDuplicates = candidates.map((c) => ({ cardNumber: c.cardNumber, reasons: c.reasons }));

    const profile = await reg.createPatientFile(dynamodb, ENCOUNTERS_TABLE, value, ninHash, {
      source: isStaff ? "RECEPTION" : "SELF",
      verified: isStaff,
      actor,
      ownerId: isStaff ? null : actor.id,
      ownerEmail: isStaff ? null : actor.email,
      possibleDuplicates,
    });

    await reg.audit(dynamodb, AUDIT_TABLE, {
      actor,
      action: "PROFILE_CREATED",
      cardNumber: profile.cardNumber,
      detail: {
        source: profile.source,
        category: profile.category,
        possibleDuplicates: possibleDuplicates.map((c) => c.cardNumber),
      },
    });
    return respond(201, {
      success: true,
      registrationRef: profile.registrationRef,
      fileStatus: profile.fileStatus,
      feeDue: profile.feeDue,
      name: profile.displayName,
      age: reg.ageFromDob(profile.dob),
      flaggedForReview: possibleDuplicates.length > 0,
      message: "File started. Pay the file-opening fee at the cashier to receive the card number.",
    });
  } catch (error) {
    console.error("Error in PatientRegister Lambda:", error);
    return respond(500, { error: "INTERNAL_ERROR", message: "Registration failed, please try again" });
  }
};
