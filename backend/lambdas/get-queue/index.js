const { authorize } = require("./auth");
const AWS = require("aws-sdk");

const dynamodb = new AWS.DynamoDB.DocumentClient();
const TABLE = process.env.ENCOUNTERS_TABLE;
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

// The hospital day is the Lagos day (UTC+1, no daylight saving)
const today = () => new Date(Date.now() + 3600 * 1000).toISOString().split("T")[0];

// Same rule as call-next: only these may be called
const READY = ["PAID", "COVERED", "WAIVED", "NOT_REQUIRED"];
const isReady = (item) => !item.paymentStatus || READY.includes(item.paymentStatus);

// Every waiting patient for a date, in priority order (emergency first, then FIFO).
// Reads all pages and keeps only CHECKED_IN patients: CALLED and COMPLETED ones stay in the
// index but are no longer waiting.
async function fetchWaiting(date) {
  const items = [];
  let lastKey;
  do {
    const res = await dynamodb
      .query({
        TableName: TABLE,
        IndexName: "GSI1",
        KeyConditionExpression: "GSI1PK = :pk",
        ExpressionAttributeValues: { ":pk": `DEPT#GOPD#DATE#${date}#QUEUE` },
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
    const auth = authorize(
      event,
      ["RECEPTION", "CASHIER", "VERIFICATION", "CLINICIAN"],
      respond,
    );
    if (auth.error) return auth.error;
    const date = today();
    const waiting = await fetchWaiting(date);

    // Position and wait count only patients who can actually be called
    let readyIndex = 0;
    const queue = waiting.map((item, idx) => {
      const ready = isReady(item);
      const entry = {
        patientId: item.patientId,
        queueNumber: item.queueNumber,
        name: item.displayName,
        phone: item.phone,
        cardNumber: item.cardNumber || null,
        patientType: item.patientType,
        urgency: item.urgency,
        currentStage: item.currentStage,
        status: item.status,
        purposeLabel: item.purposeLabel || null,
        visitRef: item.visitRef || null,
        paymentStatus: item.paymentStatus || null,
        feeDue: item.feeDue || 0,
        ready,
        recordFlag: item.recordFlag || null,
        idConfirmed: item.idConfirmed === undefined ? null : item.idConfirmed,
        position: idx + 1,
        estimatedWaitMinutes: ready ? readyIndex * MINUTES_PER_PATIENT : null,
      };
      if (ready) readyIndex += 1;
      return entry;
    });

    return {
      statusCode: 200,
      headers: corsHeaders,
      body: JSON.stringify({
        success: true,
        department: "GOPD",
        date,
        queueLength: queue.length,
        readyCount: readyIndex,
        awaitingPaymentCount: queue.length - readyIndex,
        queue,
        message: `Queue contains ${queue.length} waiting patients`,
      }),
    };
  } catch (error) {
    console.error("Error in GetQueue:", error);
    return {
      statusCode: 500,
      headers: corsHeaders,
      body: JSON.stringify({ error: "INTERNAL_ERROR", message: error.message }),
    };
  }
};
