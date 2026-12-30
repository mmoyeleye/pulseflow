const { authorize } = require("./auth");
const { randomUUID } = require("crypto");
const AWS = require("aws-sdk");

const dynamodb = new AWS.DynamoDB.DocumentClient();
const TABLE = process.env.ENCOUNTERS_TABLE;
const AUDIT_TABLE = process.env.AUDIT_TABLE;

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

// Payment gate: only a visit that is paid, covered, waived or an emergency may be called.
// Visits created before payment tracking existed have no paymentStatus and count as ready.
const READY = ["PAID", "COVERED", "WAIVED", "NOT_REQUIRED"];
const isReady = (item) => !item.paymentStatus || READY.includes(item.paymentStatus);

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
    const auth = authorize(event, ["CLINICIAN"], respond);
    if (auth.error) return auth.error;
    const actor = auth.actor;
    const date = today();
    const waiting = await fetchWaiting(date);

    if (waiting.length === 0) {
      return respond(409, {
        error: "QUEUE_EMPTY",
        message: "No patients are waiting",
      });
    }

    const ready = waiting.filter(isReady);
    if (ready.length === 0) {
      return respond(409, {
        error: "NONE_READY",
        message: `${waiting.length} waiting, but none has paid or been cleared yet. They must see the cashier or the verification desk first.`,
        awaitingPayment: waiting.length,
      });
    }

    // Call the first ready patient. The condition means that if another staff member
    // has just called this patient, the update fails and we move to the next one.
    // Payment is checked again in the condition so a voided payment cannot slip through.
    for (const candidate of ready) {
      try {
        const at = new Date().toISOString();
        const result = await dynamodb
          .update({
            TableName: TABLE,
            Key: { PK: candidate.PK, SK: candidate.SK },
            UpdateExpression:
              "SET #status = :called, lastUpdatedAt = :now, lastUpdatedBy = :by ADD version :one",
            ConditionExpression:
              "#status = :waiting AND (attribute_not_exists(paymentStatus) OR paymentStatus IN (:p1, :p2, :p3, :p4))",
            ExpressionAttributeNames: { "#status": "status" },
            ExpressionAttributeValues: {
              ":called": "CALLED",
              ":waiting": "CHECKED_IN",
              ":now": at,
              ":by": actor.id,
              ":one": 1,
              ":p1": READY[0],
              ":p2": READY[1],
              ":p3": READY[2],
              ":p4": READY[3],
            },
            ReturnValues: "ALL_NEW",
          })
          .promise();

        const p = result.Attributes;
        await dynamodb
          .put({
            TableName: AUDIT_TABLE,
            Item: {
              auditId: randomUUID(),
              at,
              actorId: actor.id,
              actorEmail: actor.email,
              action: "PATIENT_CALLED",
              cardNumber: p.cardNumber || null,
              detail: { patientId: p.patientId, queueNumber: p.queueNumber, visitRef: p.visitRef || null },
            },
          })
          .promise();

        return respond(200, {
          success: true,
          patientId: p.patientId,
          name: p.displayName,
          cardNumber: p.cardNumber || null,
          patientType: p.patientType,
          urgency: p.urgency,
          queueNumber: p.queueNumber,
          purposeLabel: p.purposeLabel || null,
          visitRef: p.visitRef || null,
          recordFlag: p.recordFlag || null,
          status: "CALLED",
          version: p.version,
          message: `Called ${p.displayName}`,
        });
      } catch (err) {
        if (err.code !== "ConditionalCheckFailedException") throw err;
        // Called by someone else, or no longer cleared; try the next patient
      }
    }

    return respond(409, {
      error: "QUEUE_EMPTY",
      message: "No patients are ready to be called",
    });
  } catch (error) {
    console.error("Error in CallNext:", error);
    return respond(500, { error: "INTERNAL_ERROR", message: error.message });
  }
};
