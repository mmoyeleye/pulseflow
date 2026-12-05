const AWS = require("aws-sdk");
const { authorize } = require("./auth");
const reg = require("./registration");
const { blindIndex } = require("./fieldcrypto");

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

// Two routes share this function:
//   POST /register  public, a patient opens their own file (unverified until reception sees them)
//   POST /patients  staff (RECEPTION), registration at the desk; shows duplicate candidates
exports.handler = async (event) => {
  try {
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
      cardNumber: profile.cardNumber,
      name: profile.displayName,
      age: reg.ageFromDob(profile.dob),
      flaggedForReview: possibleDuplicates.length > 0,
      message: isStaff
        ? "Patient file opened."
        : "Your file is open. Keep your card number and show it at reception when you visit.",
    });
  } catch (error) {
    console.error("Error in PatientRegister Lambda:", error);
    return respond(500, { error: "INTERNAL_ERROR", message: "Registration failed, please try again" });
  }
};
