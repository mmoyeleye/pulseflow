const AWS = require("aws-sdk");
const { v4: uuidv4 } = require("uuid");
const { authorize } = require("./auth");
const { normalizeCard, getProfile } = require("./profile");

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

const summary = (p) =>
  p && {
    cardNumber: p.cardNumber,
    displayName: p.displayName,
    dob: p.dob || null,
    sex: p.sex || null,
    phones: p.phones || [],
    address: p.address || null,
    ninLast4: p.ninLast4 || null,
    createdAt: p.createdAt,
    source: p.source,
    mergedInto: p.mergedInto || null,
  };

async function audit(actor, action, cardNumber, detail) {
  try {
    await dynamodb
      .put({
        TableName: AUDIT_TABLE,
        Item: {
          auditId: uuidv4(),
          at: new Date().toISOString(),
          actorId: actor.id,
          actorEmail: actor.email,
          action,
          cardNumber,
          detail,
        },
      })
      .promise();
  } catch (err) {
    console.error("AUDIT_WRITE_FAILED", action, err);
  }
}

// RECORDS (or SUPERVISOR): background review of possible duplicate files.
//   GET  /duplicates                       open items with the new file and its candidates
//   POST /duplicates/{card}/resolve        { decision: "NOT_DUPLICATE" | "DUPLICATE_OF", ofCard }
// "Duplicate of" links the new file to the main one (an alias): future visits go on the main
// file. It does not move old visit history.
exports.handler = async (event) => {
  try {
    const auth = authorize(event, ["RECORDS"], respond);
    if (auth.error) return auth.error;
    const actor = auth.actor;

    if (event.httpMethod === "GET") {
      const res = await dynamodb
        .query({
          TableName: ENCOUNTERS_TABLE,
          KeyConditionExpression: "PK = :pk AND begins_with(SK, :sk)",
          FilterExpression: "#st = :open",
          ExpressionAttributeNames: { "#st": "status" },
          ExpressionAttributeValues: { ":pk": "REVIEW#DUPLICATES", ":sk": "CARD#", ":open": "OPEN" },
        })
        .promise();

      const items = [];
      for (const item of (res.Items || []).slice(0, 50)) {
        const file = await getProfile(dynamodb, ENCOUNTERS_TABLE, item.cardNumber);
        const candidates = [];
        for (const c of item.candidates || []) {
          const cp = await getProfile(dynamodb, ENCOUNTERS_TABLE, c.cardNumber);
          if (cp) candidates.push({ ...summary(cp), reasons: c.reasons });
        }
        items.push({ cardNumber: item.cardNumber, createdAt: item.createdAt, file: summary(file), candidates });
      }
      items.sort((a, b) => (a.createdAt < b.createdAt ? -1 : 1));
      return respond(200, { items });
    }

    if (event.httpMethod === "POST") {
      const card = normalizeCard(event.pathParameters && event.pathParameters.card);
      if (!card) return respond(400, { error: "INVALID_CARD", message: "Invalid card number" });

      let body;
      try {
        body = JSON.parse(event.body || "{}");
      } catch (e) {
        return respond(400, { error: "INVALID_JSON", message: "Request body must be valid JSON" });
      }

      const now = new Date().toISOString();
      const reviewKey = { PK: "REVIEW#DUPLICATES", SK: `CARD#${card}` };
      const profileKey = { PK: `CARD#${card}`, SK: "PROFILE" };

      let profileUpdate;
      let values;
      let action;
      let detail;

      if (body.decision === "NOT_DUPLICATE") {
        profileUpdate = "SET reviewStatus = :rs, reviewedBy = :by, reviewedAt = :at";
        values = { ":rs": "CLEARED", ":by": actor.id, ":at": now };
        action = "DUPLICATE_REVIEW_CLEARED";
        detail = {};
      } else if (body.decision === "DUPLICATE_OF") {
        const ofCard = normalizeCard(body.ofCard);
        if (!ofCard || ofCard === card) {
          return respond(400, { error: "INVALID_TARGET", message: "Choose the main file this one duplicates" });
        }
        const target = await getProfile(dynamodb, ENCOUNTERS_TABLE, ofCard);
        if (!target) return respond(404, { error: "FILE_NOT_FOUND", message: "Main file not found" });
        const root = target.mergedInto || ofCard; // follow one level so chains never form
        if (root === card) {
          return respond(400, { error: "INVALID_TARGET", message: "These files already point at each other" });
        }
        profileUpdate = "SET reviewStatus = :rs, mergedInto = :main, reviewedBy = :by, reviewedAt = :at";
        values = { ":rs": "MERGED", ":main": root, ":by": actor.id, ":at": now };
        action = "DUPLICATE_REVIEW_LINKED";
        detail = { mainFile: root };
      } else {
        return respond(400, { error: "INVALID_DECISION", message: "decision must be NOT_DUPLICATE or DUPLICATE_OF" });
      }

      try {
        await dynamodb
          .update({
            TableName: ENCOUNTERS_TABLE,
            Key: reviewKey,
            UpdateExpression: "SET #st = :done, resolvedBy = :by, resolvedAt = :at, decision = :d",
            ConditionExpression: "#st = :open",
            ExpressionAttributeNames: { "#st": "status" },
            ExpressionAttributeValues: { ":done": "RESOLVED", ":open": "OPEN", ":by": actor.id, ":at": now, ":d": body.decision },
          })
          .promise();
      } catch (err) {
        if (err.code === "ConditionalCheckFailedException") {
          return respond(409, { error: "ALREADY_RESOLVED", message: "This item was already resolved or does not exist" });
        }
        throw err;
      }

      await dynamodb
        .update({
          TableName: ENCOUNTERS_TABLE,
          Key: profileKey,
          UpdateExpression: profileUpdate,
          ExpressionAttributeValues: values,
        })
        .promise();

      await audit(actor, action, card, detail);
      return respond(200, { success: true, cardNumber: card, decision: body.decision });
    }

    return respond(405, { error: "METHOD_NOT_ALLOWED", message: "Not supported" });
  } catch (error) {
    console.error("Error in DuplicateReview Lambda:", error);
    return respond(500, { error: "INTERNAL_ERROR", message: "Request failed, please try again" });
  }
};
