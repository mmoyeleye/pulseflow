const AWS = require("aws-sdk");
const { authorize } = require("./auth");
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

// Routes sharing this function:
//   POST /register/status  public, check the file and collect the card number after payment
//   POST /register  public, a patient opens their own file (unverified until reception sees them)
//   POST /patients  staff (RECEPTION), registration at the desk; shows duplicate candidates
exports.handler = async (event) => {
  try {
    if (event.resource === "/register/status") return await fileStatus(event);
    const isStaff = event.resource === "/patients";
    let actor = null;
    if (isStaff) {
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

    const { errors, value } = reg.validate(body);
    if (Object.keys(errors).length > 0) {
      return respond(400, {
        error: "VALIDATION_FAILED",
        message: "Some details need attention",
        fields: errors,
      });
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
