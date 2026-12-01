const AWS = require("aws-sdk");

const dynamodb = new AWS.DynamoDB.DocumentClient();
const TABLE = process.env.ENCOUNTERS_TABLE;
const DEPT = "GOPD";
const MINUTES_PER_PATIENT = 10;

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
const today = () => new Date().toISOString().split("T")[0];

function normalizePhone(raw) {
  if (typeof raw !== "string") return null;
  const digits = raw.replace(/[\s\-()]/g, "");
  const match = digits.match(/^(?:\+?234|0)([789][01]\d{8})$/);
  return match ? "0" + match[1] : null;
}

async function fetchWaiting(date) {
  const items = [];
  let lastKey;
  do {
    const res = await dynamodb
      .query({
        TableName: TABLE,
        IndexName: "GSI1",
        KeyConditionExpression: "GSI1PK = :pk",
        ExpressionAttributeValues: { ":pk": `DEPT#${DEPT}#DATE#${date}#QUEUE` },
        ScanIndexForward: true,
        ExclusiveStartKey: lastKey,
      })
      .promise();
    items.push(...res.Items);
    lastKey = res.LastEvaluatedKey;
  } while (lastKey);
  return items.filter((item) => item.status === "CHECKED_IN");
}

exports.handler = async (event) => {
  try {
    let body;
    try {
      body = JSON.parse(event.body || "{}");
    } catch (e) {
      return respond(400, {
        error: "INVALID_JSON",
        message: "Request body must be valid JSON",
      });
    }

    // One answer for every failure, so this endpoint cannot be used to probe for valid cards
    const notFound = () =>
      respond(404, {
        error: "NOT_FOUND",
        message:
          "No matching patient found. Check the card number and phone number.",
      });

    const phone = normalizePhone(body.phone);
    const cardNumber =
      typeof body.cardNumber === "string"
        ? body.cardNumber.trim().toUpperCase()
        : "";
    if (!phone || !/^GOPD-[A-Z0-9]{6}$/.test(cardNumber)) return notFound();

    const profileRes = await dynamodb
      .get({
        TableName: TABLE,
        Key: { PK: `PROFILE#${phone}`, SK: "PROFILE" },
      })
      .promise();
    const profile = profileRes.Item;
    if (!profile || profile.cardNumber !== cardNumber) return notFound();

    const date = today();
    const visits = await dynamodb
      .query({
        TableName: TABLE,
        KeyConditionExpression: "PK = :pk AND begins_with(SK, :sk)",
        ExpressionAttributeValues: {
          ":pk": `DEPT#${DEPT}#DATE#${date}`,
          ":sk": `PATIENT#${profile.patientId}#`,
        },
      })
      .promise();

    if (visits.Items.length === 0) {
      return respond(200, {
        cardNumber,
        name: profile.displayName,
        status: "NOT_CHECKED_IN",
        position: null,
        estimatedWaitMinutes: 0,
        message: "You have not checked in today.",
      });
    }

    const visit = visits.Items.sort((a, b) =>
      String(b.createdAt).localeCompare(String(a.createdAt)),
    )[0];

    let position = null;
    let estimatedWaitMinutes = 0;
    if (visit.status === "CHECKED_IN") {
      const waiting = await fetchWaiting(date);
      const idx = waiting.findIndex(
        (item) => item.patientId === profile.patientId,
      );
      if (idx >= 0) {
        position = idx + 1;
        estimatedWaitMinutes = idx * MINUTES_PER_PATIENT;
      }
    }

    // Deliberately no phone number in the response
    return respond(200, {
      cardNumber,
      name: visit.displayName,
      queueNumber: visit.queueNumber,
      status: visit.status,
      currentStage: visit.currentStage,
      position,
      estimatedWaitMinutes,
      message: "Status retrieved",
    });
  } catch (error) {
    console.error("Error in PatientLookup Lambda:", error);
    return respond(500, {
      error: "INTERNAL_ERROR",
      message: "Could not retrieve status, please try again",
    });
  }
};
