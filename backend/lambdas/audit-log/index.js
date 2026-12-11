const AWS = require("aws-sdk");
const { authorize, getActor } = require("./auth");

const dynamodb = new AWS.DynamoDB.DocumentClient();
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

// Staff can read only their own activity with ?mine=true; the full audit log is supervisor-only.
// Reads the audit table with a scan, which is fine at pilot size. At hospital scale we would add
// an index by actor and time.
exports.handler = async (event) => {
  try {
    const q = event.queryStringParameters || {};
    const mine = q.mine === "true";
    let actor;
    if (mine) {
      actor = getActor(event);
      if (!actor) return respond(401, { error: "UNAUTHENTICATED", message: "Sign in required" });
    } else {
      const auth = authorize(event, [], respond); // empty list: only SUPERVISOR passes
      if (auth.error) return auth.error;
    }

    const limit = Math.min(Math.max(parseInt(q.limit, 10) || 100, 1), 500);

    const names = {};
    const values = {};
    const filters = [];
    if (mine) {
      filters.push("actorId = :actorId");
      values[":actorId"] = actor.id;
    }
    if (q.card && /^GOPD-[A-Z0-9]{6}$/.test(q.card.toUpperCase())) {
      filters.push("cardNumber = :card");
      values[":card"] = q.card.toUpperCase();
    }
    if (q.action && /^[A-Z_]{3,40}$/.test(q.action)) {
      filters.push("#act = :act");
      names["#act"] = "action";
      values[":act"] = q.action;
    }

    const items = [];
    let startKey;
    let pages = 0;
    do {
      const params = { TableName: AUDIT_TABLE, ExclusiveStartKey: startKey };
      if (filters.length) {
        params.FilterExpression = filters.join(" AND ");
        params.ExpressionAttributeValues = values;
        if (Object.keys(names).length) params.ExpressionAttributeNames = names;
      }
      const res = await dynamodb.scan(params).promise();
      items.push(...(res.Items || []));
      startKey = res.LastEvaluatedKey;
      pages += 1;
    } while (startKey && pages < 10);

    items.sort((a, b) => (a.at < b.at ? 1 : -1));
    return respond(200, { items: items.slice(0, limit), truncated: Boolean(startKey) });
  } catch (error) {
    console.error("Error in AuditLog Lambda:", error);
    return respond(500, { error: "INTERNAL_ERROR", message: "Request failed, please try again" });
  }
};
