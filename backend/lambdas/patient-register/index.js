const AWS = require("aws-sdk");
const {
  normalizePhone,
  normalizeName,
  createProfile,
} = require("./profile");

const dynamodb = new AWS.DynamoDB.DocumentClient();
const ENCOUNTERS_TABLE = process.env.ENCOUNTERS_TABLE;

const respond = (statusCode, body) => ({
  statusCode,
  headers: {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Content-Type,Authorization",
    "Content-Type": "application/json",
  },
  body: JSON.stringify(body),
});

// Public. A patient opens their own file once and gets a permanent card number.
// Joining the queue still happens at reception, which also confirms the file.
exports.handler = async (event) => {
  try {
    let body;
    try {
      body = JSON.parse(event.body || "{}");
    } catch (e) {
      return respond(400, { error: "INVALID_JSON", message: "Request body must be valid JSON" });
    }

    const name = normalizeName(body.name);
    if (!name) {
      return respond(400, {
        error: "INVALID_NAME",
        message: "Name must be 2 to 100 letters (spaces, apostrophes, hyphens and full stops allowed)",
      });
    }

    const phone = normalizePhone(body.phone);
    if (!phone) {
      return respond(400, {
        error: "INVALID_PHONE",
        message: "Enter a valid Nigerian mobile number, for example 08012345678",
      });
    }

    const profile = await createProfile(dynamodb, ENCOUNTERS_TABLE, {
      name,
      phone,
      source: "SELF",
      verified: false,
    });

    return respond(201, {
      success: true,
      cardNumber: profile.cardNumber,
      name,
      message: "Your file is open. Keep your card number and show it at reception when you visit.",
    });
  } catch (error) {
    console.error("Error in PatientRegister Lambda:", error);
    return respond(500, { error: "INTERNAL_ERROR", message: "Registration failed, please try again" });
  }
};
