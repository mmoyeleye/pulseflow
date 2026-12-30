const AWS = require("aws-sdk");

const dynamodb = new AWS.DynamoDB.DocumentClient();
const ENCOUNTERS_TABLE = process.env.ENCOUNTERS_TABLE;
const DEPT = "GOPD";
const MINUTES_PER_PATIENT = 10;
const READY = ["PAID", "COVERED", "WAIVED", "NOT_REQUIRED"];
const isReady = (item) => !item.paymentStatus || READY.includes(item.paymentStatus);
const CARD_RE = /^GOPD-[A-Z0-9]{6}$/;

const respond = (statusCode, body) => ({
  statusCode,
  headers: {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Content-Type,Authorization",
    "Content-Type": "application/json",
  },
  body: JSON.stringify(body),
});

const notFound = () =>
  respond(404, {
    error: "NOT_FOUND",
    message: "We could not find a match for that card number.",
  });

async function fetchWaiting(today) {
  const items = [];
  let startKey;
  do {
    const res = await dynamodb
      .query({
        TableName: ENCOUNTERS_TABLE,
        IndexName: "GSI1",
        KeyConditionExpression: "GSI1PK = :pk",
        FilterExpression: "#st = :s",
        ExpressionAttributeNames: { "#st": "status" },
        ExpressionAttributeValues: {
          ":pk": `DEPT#${DEPT}#DATE#${today}#QUEUE`,
          ":s": "CHECKED_IN",
        },
        ExclusiveStartKey: startKey,
      })
      .promise();
    items.push(...res.Items);
    startKey = res.LastEvaluatedKey;
  } while (startKey);
  return items;
}

// Public. The card number is the only thing needed, and the answer carries no
// personal details: no name, no phone number, only queue information.
exports.handler = async (event) => {
  try {
    let body;
    try {
      body = JSON.parse(event.body || "{}");
    } catch (e) {
      return respond(400, { error: "INVALID_JSON", message: "Request body must be valid JSON" });
    }

    const card =
      typeof body.cardNumber === "string" ? body.cardNumber.trim().toUpperCase() : "";
    if (!CARD_RE.test(card)) return notFound();

    const profileRes = await dynamodb
      .get({
        TableName: ENCOUNTERS_TABLE,
        Key: { PK: `CARD#${card}`, SK: "PROFILE" },
      })
      .promise();
    const profile = profileRes.Item;
    if (!profile) return notFound();

    // A merged file also checks the main file's visits
    const patientIds = [profile.patientId];
    if (profile.mergedInto) {
      const mainRes = await dynamodb
        .get({ TableName: ENCOUNTERS_TABLE, Key: { PK: `CARD#${profile.mergedInto}`, SK: "PROFILE" } })
        .promise();
      if (mainRes.Item) patientIds.push(mainRes.Item.patientId);
    }

    const today = new Date(Date.now() + 3600 * 1000).toISOString().split("T")[0]; // Lagos day, same as the queue
    let visit = null;
    for (const pid of patientIds) {
      const visitRes = await dynamodb
        .query({
          TableName: ENCOUNTERS_TABLE,
          KeyConditionExpression: "PK = :pk AND begins_with(SK, :sk)",
          ExpressionAttributeValues: {
            ":pk": `DEPT#${DEPT}#DATE#${today}`,
            ":sk": `PATIENT#${pid}#`,
          },
          ScanIndexForward: false,
          Limit: 1,
        })
        .promise();
      const found = visitRes.Items && visitRes.Items[0];
      if (found && (!visit || found.createdAt > visit.createdAt)) visit = found;
    }

    if (!visit) {
      return respond(200, { cardNumber: card, status: "NOT_CHECKED_IN" });
    }

    let position = null;
    let estimatedWaitMinutes = null;
    if (visit.status === "CHECKED_IN") {
      // Only patients who can be called count. Someone who has not paid yet has no place
      // in the line until payment is recorded.
      if (isReady(visit)) {
        const waiting = (await fetchWaiting(today)).filter(isReady);
        waiting.sort((a, b) => (a.GSI1SK < b.GSI1SK ? -1 : a.GSI1SK > b.GSI1SK ? 1 : 0));
        const index = waiting.findIndex((w) => w.patientId === visit.patientId);
        if (index >= 0) {
          position = index + 1;
          estimatedWaitMinutes = index * MINUTES_PER_PATIENT;
        }
      }
    }

    return respond(200, {
      cardNumber: card,
      status: visit.status,
      currentStage: visit.currentStage,
      queueNumber: visit.queueNumber,
      visitRef: visit.visitRef || null,
      purpose: visit.purposeLabel || null,
      paymentStatus: visit.paymentStatus || null,
      feeDue: visit.feeDue || 0,
      position,
      estimatedWaitMinutes,
    });
  } catch (error) {
    console.error("Error in PatientLookup Lambda:", error);
    return respond(500, { error: "INTERNAL_ERROR", message: "Lookup failed, please try again" });
  }
};
