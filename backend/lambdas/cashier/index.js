const AWS = require("aws-sdk");
const { v4: uuidv4 } = require("uuid");
const { authorize } = require("./auth");

const dynamodb = new AWS.DynamoDB.DocumentClient();
const TABLE = process.env.ENCOUNTERS_TABLE;
const AUDIT_TABLE = process.env.AUDIT_TABLE;

const METHODS = ["CASH", "POS", "TRANSFER"];
const INSURED_CATEGORIES = ["HMO", "NHIA", "CORPORATE"];

const respond = (statusCode, body) => ({
  statusCode,
  headers: {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Content-Type,Authorization",
    "Content-Type": "application/json",
  },
  body: JSON.stringify(body),
});

// The cashier's working day is the Lagos calendar day (UTC+1, no daylight saving)
const lagosDate = () => new Date(Date.now() + 3600 * 1000).toISOString().split("T")[0];

function ageFromDob(dob) {
  if (!dob) return null;
  const [y, m, d] = dob.split("-").map(Number);
  const now = new Date();
  let age = now.getUTCFullYear() - y;
  if (now.getUTCMonth() + 1 < m || (now.getUTCMonth() + 1 === m && now.getUTCDate() < d)) age -= 1;
  return age;
}

function cleanText(raw, min, max) {
  const s = typeof raw === "string" ? raw.trim().replace(/\s+/g, " ") : "";
  return s.length >= min && s.length <= max ? s : null;
}

async function loadByRef(ref) {
  if (!/^REG-[A-Z0-9]{6}$/.test(ref)) return null;
  const pointer = await dynamodb.get({ TableName: TABLE, Key: { PK: `REF#${ref}`, SK: "REF" } }).promise();
  if (!pointer.Item) return null;
  const res = await dynamodb
    .get({ TableName: TABLE, Key: { PK: `CARD#${pointer.Item.cardNumber}`, SK: "PROFILE" } })
    .promise();
  return res.Item || null;
}

function summary(p) {
  const status = p.fileStatus || "ACTIVE";
  return {
    registrationRef: p.registrationRef,
    displayName: p.displayName,
    age: ageFromDob(p.dob),
    sex: p.sex,
    category: p.category,
    fileStatus: status,
    feeDue: p.feeDue || 0,
    fee: p.fee || null,
    cardNumber: status === "ACTIVE" ? p.cardNumber : null,
  };
}

async function nextReceiptNumber(date) {
  const res = await dynamodb
    .update({
      TableName: TABLE,
      Key: { PK: `COUNTER#RECEIPT#${date}`, SK: "COUNTER" },
      UpdateExpression: "SET seq = if_not_exists(seq, :zero) + :inc",
      ExpressionAttributeValues: { ":zero": 0, ":inc": 1 },
      ReturnValues: "ALL_NEW",
    })
    .promise();
  return `RCP-${date.replace(/-/g, "")}-${String(res.Attributes.seq).padStart(4, "0")}`;
}

async function activate(profile, fee, actor) {
  try {
    await dynamodb
      .update({
        TableName: TABLE,
        Key: { PK: `CARD#${profile.cardNumber}`, SK: "PROFILE" },
        UpdateExpression: "SET fileStatus = :active, fee = :fee, activatedAt = :at, activatedBy = :by",
        ConditionExpression: "fileStatus = :pending",
        ExpressionAttributeValues: {
          ":active": "ACTIVE",
          ":pending": "PENDING_PAYMENT",
          ":fee": fee,
          ":at": new Date().toISOString(),
          ":by": actor.id,
        },
      })
      .promise();
    return true;
  } catch (err) {
    if (err.code === "ConditionalCheckFailedException") return false;
    throw err;
  }
}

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

const parseBody = (event) => {
  try {
    return JSON.parse(event.body || "{}");
  } catch (e) {
    return null;
  }
};

// ---------- visit (consultation) payments ----------

async function findVisit(raw) {
  const key = String(raw || "").trim().toUpperCase();
  if (/^VIS-[A-Z0-9]{6}$/.test(key)) {
    const ptr = await dynamodb.get({ TableName: TABLE, Key: { PK: `VISIT#${key}`, SK: "VISIT" } }).promise();
    if (!ptr.Item) return null;
    const res = await dynamodb.get({ TableName: TABLE, Key: { PK: ptr.Item.encPK, SK: ptr.Item.encSK } }).promise();
    return res.Item || null;
  }
  if (/^GOPD-[A-Z0-9]{6}$/.test(key)) {
    const prof = await dynamodb.get({ TableName: TABLE, Key: { PK: `CARD#${key}`, SK: "PROFILE" } }).promise();
    if (!prof.Item) return null;
    const today = new Date().toISOString().split("T")[0]; // same UTC day the queue uses
    const res = await dynamodb
      .query({
        TableName: TABLE,
        KeyConditionExpression: "PK = :pk AND begins_with(SK, :sk)",
        ExpressionAttributeValues: { ":pk": `DEPT#GOPD#DATE#${today}`, ":sk": `PATIENT#${prof.Item.patientId}#` },
        ScanIndexForward: false,
        Limit: 1,
      })
      .promise();
    return (res.Items && res.Items[0]) || null;
  }
  return null;
}

function visitSummary(v) {
  return {
    visitRef: v.visitRef,
    cardNumber: v.cardNumber,
    displayName: v.displayName,
    patientType: v.patientType,
    purposeLabel: v.purposeLabel || v.visitReason,
    queueNumber: v.queueNumber,
    status: v.status,
    paymentStatus: v.paymentStatus || "NOT_REQUIRED",
    feeDue: v.feeDue || 0,
    payment: v.payment || null,
  };
}

async function setVisitPayment(visit, nextStatus, payment) {
  try {
    await dynamodb
      .update({
        TableName: TABLE,
        Key: { PK: visit.PK, SK: visit.SK },
        UpdateExpression: "SET paymentStatus = :next, payment = :pay, lastUpdatedAt = :at",
        ConditionExpression: "paymentStatus = :cur",
        ExpressionAttributeValues: {
          ":next": nextStatus,
          ":pay": payment,
          ":at": new Date().toISOString(),
          ":cur": visit.paymentStatus,
        },
      })
      .promise();
    return true;
  } catch (err) {
    if (err.code === "ConditionalCheckFailedException") return false;
    throw err;
  }
}

// GET  /cashier/visits/{ref}             find today's visit by visit reference or card number
// POST /cashier/visits/{ref}/payment     record the visit fee
// POST /cashier/visits/{ref}/coverage    insurance confirmed (HMO/NHIA/corporate visits)
// POST /cashier/visits/{ref}/waiver      supervisor only
async function visitRoutes(event, actor, isSupervisor) {
  const visit = await findVisit(event.pathParameters && event.pathParameters.ref);
  if (!visit) return respond(404, { error: "VISIT_NOT_FOUND", message: "No visit today matches that reference or card number" });

  if (event.httpMethod === "GET") return respond(200, visitSummary(visit));

  const body = parseBody(event);
  if (body === null) return respond(400, { error: "INVALID_JSON", message: "Request body must be valid JSON" });

  const current = visit.paymentStatus || "NOT_REQUIRED";
  if (current !== "PENDING_PAYMENT" && current !== "PENDING_COVERAGE") {
    return respond(409, { error: "ALREADY_PROCESSED", message: "This visit does not need payment or was already processed" });
  }

  if (event.resource === "/cashier/visits/{ref}/payment") {
    // A patient whose visit is waiting on insurance pays only if coverage is not available
    if (current === "PENDING_COVERAGE" && body.confirmSelfPay !== true) {
      return respond(409, {
        error: "INSURED_CONFIRM_REQUIRED",
        message: `This is a ${visit.patientType} visit awaiting coverage. Confirm coverage instead, or confirm that the patient is paying themselves.`,
      });
    }
    if (!Number.isInteger(body.amount) || body.amount !== (visit.feeDue || 0)) {
      return respond(400, { error: "WRONG_AMOUNT", message: `The fee is ${visit.feeDue || 0} naira. Enter exactly that amount.` });
    }
    if (!METHODS.includes(body.method)) {
      return respond(400, { error: "INVALID_METHOD", message: `Payment method must be one of: ${METHODS.join(", ")}` });
    }
    let reference = "";
    if (body.method !== "CASH") {
      reference = cleanText(body.reference, 3, 50);
      if (!reference) return respond(400, { error: "REFERENCE_REQUIRED", message: "Enter the POS or transfer reference (3 to 50 characters)" });
    }

    const date = lagosDate();
    const receiptNo = await nextReceiptNumber(date);
    const now = new Date().toISOString();
    const payment = { status: "PAID", amount: body.amount, method: body.method, reference, receiptNo, paidAt: now };
    if (!(await setVisitPayment(visit, "PAID", payment))) {
      return respond(409, { error: "ALREADY_PROCESSED", message: "This visit was just processed by someone else" });
    }

    await dynamodb
      .put({
        TableName: TABLE,
        Item: {
          PK: `PAYMENT#${date}`,
          SK: `${now}#${receiptNo}`,
          receiptNo,
          status: "PAID",
          purpose: "VISIT",
          visitRef: visit.visitRef,
          cardNumber: visit.cardNumber,
          patientName: visit.displayName,
          amount: body.amount,
          method: body.method,
          reference,
          cashierId: actor.id,
          cashierEmail: actor.email,
          createdAt: now,
        },
      })
      .promise();
    await audit(actor, "VISIT_FEE_PAID", visit.cardNumber, { visitRef: visit.visitRef, receiptNo, amount: body.amount, method: body.method });
    return respond(200, { success: true, receiptNo, amount: body.amount, method: body.method, name: visit.displayName, queueNumber: visit.queueNumber });
  }

  if (event.resource === "/cashier/visits/{ref}/coverage") {
    if (current !== "PENDING_COVERAGE") {
      return respond(400, { error: "NOT_AWAITING_COVERAGE", message: "Only HMO, NHIA or corporate visits awaiting coverage can be confirmed" });
    }
    const note = cleanText(body.note, 3, 200);
    if (!note) return respond(400, { error: "NOTE_REQUIRED", message: "Enter the membership or authorisation number (3 to 200 characters)" });
    const payment = { status: "COVERED", note, coveredAt: new Date().toISOString(), coveredBy: actor.id };
    if (!(await setVisitPayment(visit, "COVERED", payment))) {
      return respond(409, { error: "ALREADY_PROCESSED", message: "This visit was just processed by someone else" });
    }
    await audit(actor, "VISIT_COVERAGE_CONFIRMED", visit.cardNumber, { visitRef: visit.visitRef, note });
    return respond(200, { success: true, name: visit.displayName, queueNumber: visit.queueNumber });
  }

  if (event.resource === "/cashier/visits/{ref}/waiver") {
    if (!isSupervisor) return respond(403, { error: "SUPERVISOR_REQUIRED", message: "Only a supervisor can waive a fee" });
    const note = cleanText(body.note, 5, 200);
    if (!note) return respond(400, { error: "NOTE_REQUIRED", message: "Enter the reason for the waiver (5 to 200 characters)" });
    const payment = { status: "WAIVED", note, waivedAt: new Date().toISOString(), waivedBy: actor.id };
    if (!(await setVisitPayment(visit, "WAIVED", payment))) {
      return respond(409, { error: "ALREADY_PROCESSED", message: "This visit was just processed by someone else" });
    }
    await audit(actor, "VISIT_FEE_WAIVED", visit.cardNumber, { visitRef: visit.visitRef, note });
    return respond(200, { success: true, name: visit.displayName, queueNumber: visit.queueNumber });
  }

  return respond(404, { error: "NOT_FOUND", message: "Unknown route" });
}

// Cashier desk. Routes:
//   GET  /cashier/files/{ref}             look up a file by registration reference
//   POST /cashier/files/{ref}/payment     record the file-opening fee -> ACTIVE, card number, receipt
//   POST /cashier/files/{ref}/exemption   insurance-covered (cashier) or waiver (supervisor only)
//   GET  /cashier/payments                today's payments and totals (own payments, or all for a supervisor)
exports.handler = async (event) => {
  try {
    const isVisitRoute = String(event.resource || "").startsWith("/cashier/visits");
    const auth = authorize(event, isVisitRoute ? ["CASHIER", "VERIFICATION"] : ["CASHIER"], respond);
    if (auth.error) return auth.error;
    const actor = auth.actor;
    const isSupervisor = actor.groups.includes("SUPERVISOR");

    if (isVisitRoute) return await visitRoutes(event, actor, isSupervisor);

    if (event.resource === "/cashier/payments") {
      const qDate = event.queryStringParameters && event.queryStringParameters.date;
      const date = qDate && /^\d{4}-\d{2}-\d{2}$/.test(qDate) ? qDate : lagosDate();
      const res = await dynamodb
        .query({
          TableName: TABLE,
          KeyConditionExpression: "PK = :pk",
          ExpressionAttributeValues: { ":pk": `PAYMENT#${date}` },
        })
        .promise();
      const items = (res.Items || []).filter((i) => isSupervisor || i.cashierId === actor.id);
      const totals = { count: 0, total: 0, byMethod: {}, voidedCount: 0 };
      for (const i of items) {
        if ((i.status || "PAID") === "VOIDED") {
          totals.voidedCount += 1;
          continue;
        }
        totals.count += 1;
        totals.total += i.amount;
        totals.byMethod[i.method] = (totals.byMethod[i.method] || 0) + i.amount;
      }
      return respond(200, { date, items, totals });
    }

    // Supervisor: void a payment recorded by mistake (the card stays active; the fee is marked voided)
    if (event.resource === "/cashier/payments/{receiptNo}/void") {
      if (!isSupervisor) {
        return respond(403, { error: "SUPERVISOR_REQUIRED", message: "Only a supervisor can void a payment" });
      }
      const receiptNo = String((event.pathParameters && event.pathParameters.receiptNo) || "").trim().toUpperCase();
      const m = receiptNo.match(/^RCP-(\d{4})(\d{2})(\d{2})-\d{4}$/);
      if (!m) return respond(400, { error: "INVALID_RECEIPT", message: "Invalid receipt number" });
      const body = parseBody(event);
      if (body === null) return respond(400, { error: "INVALID_JSON", message: "Request body must be valid JSON" });
      const reason = cleanText(body.reason, 5, 200);
      if (!reason) return respond(400, { error: "REASON_REQUIRED", message: "Enter the reason for voiding (5 to 200 characters)" });

      const day = await dynamodb
        .query({
          TableName: TABLE,
          KeyConditionExpression: "PK = :pk",
          ExpressionAttributeValues: { ":pk": `PAYMENT#${m[1]}-${m[2]}-${m[3]}` },
        })
        .promise();
      const payment = (day.Items || []).find((i) => i.receiptNo === receiptNo);
      if (!payment) return respond(404, { error: "RECEIPT_NOT_FOUND", message: "No payment has that receipt number" });

      const now = new Date().toISOString();
      try {
        await dynamodb
          .update({
            TableName: TABLE,
            Key: { PK: payment.PK, SK: payment.SK },
            UpdateExpression: "SET #st = :voided, voidedAt = :at, voidedBy = :by, voidReason = :r",
            ConditionExpression: "attribute_not_exists(#st) OR #st = :paid",
            ExpressionAttributeNames: { "#st": "status" },
            ExpressionAttributeValues: { ":voided": "VOIDED", ":paid": "PAID", ":at": now, ":by": actor.id, ":r": reason },
          })
          .promise();
      } catch (err) {
        if (err.code === "ConditionalCheckFailedException") {
          return respond(409, { error: "ALREADY_VOIDED", message: "This payment was already voided" });
        }
        throw err;
      }

      if (payment.purpose === "VISIT") {
        // A voided visit payment puts the visit back to unpaid, so the patient cannot be called
        const ptr = await dynamodb.get({ TableName: TABLE, Key: { PK: `VISIT#${payment.visitRef}`, SK: "VISIT" } }).promise();
        if (ptr.Item) {
          await dynamodb
            .update({
              TableName: TABLE,
              Key: { PK: ptr.Item.encPK, SK: ptr.Item.encSK },
              UpdateExpression: "SET paymentStatus = :p, payment = :pay, lastUpdatedAt = :at",
              ExpressionAttributeValues: {
                ":p": "PENDING_PAYMENT",
                ":pay": { status: "VOIDED", receiptNo, voidedAt: now, voidReason: reason },
                ":at": now,
              },
            })
            .promise();
        }
        await audit(actor, "PAYMENT_VOIDED", payment.cardNumber, { receiptNo, amount: payment.amount, reason, purpose: "VISIT" });
        return respond(200, { success: true, receiptNo, amount: payment.amount, message: "Voided. The visit is unpaid again. Refund the patient if the money was taken." });
      }

      const prof = await dynamodb
        .get({ TableName: TABLE, Key: { PK: `CARD#${payment.cardNumber}`, SK: "PROFILE" } })
        .promise();
      if (prof.Item) {
        await dynamodb
          .update({
            TableName: TABLE,
            Key: { PK: `CARD#${payment.cardNumber}`, SK: "PROFILE" },
            UpdateExpression: "SET fee = :fee",
            ExpressionAttributeValues: {
              ":fee": { ...(prof.Item.fee || {}), status: "VOIDED", voidedAt: now, voidReason: reason },
            },
          })
          .promise();
      }
      await audit(actor, "PAYMENT_VOIDED", payment.cardNumber, { receiptNo, amount: payment.amount, reason });
      return respond(200, { success: true, receiptNo, amount: payment.amount, message: "Voided. Refund the patient if the money was taken." });
    }

    const ref = String((event.pathParameters && event.pathParameters.ref) || "").trim().toUpperCase();
    const profile = await loadByRef(ref);
    if (!profile) return respond(404, { error: "FILE_NOT_FOUND", message: "No file matches that registration reference" });

    if (event.httpMethod === "GET") return respond(200, summary(profile));

    const body = parseBody(event);
    if (body === null) return respond(400, { error: "INVALID_JSON", message: "Request body must be valid JSON" });

    if ((profile.fileStatus || "ACTIVE") !== "PENDING_PAYMENT") {
      return respond(409, { error: "ALREADY_PROCESSED", message: "This file is already active" });
    }

    if (event.resource === "/cashier/files/{ref}/payment") {
      // An HMO/NHIA/corporate patient is normally covered. Taking cash from them must be a deliberate choice.
      if (INSURED_CATEGORIES.includes(profile.category) && body.confirmSelfPay !== true) {
        return respond(409, {
          error: "INSURED_CONFIRM_REQUIRED",
          message: `This patient is registered as ${profile.category}. Activate as insurance-covered, or confirm that the patient chose to pay themselves.`,
        });
      }
      const amount = body.amount;
      if (!Number.isInteger(amount) || amount !== (profile.feeDue || 0)) {
        return respond(400, {
          error: "WRONG_AMOUNT",
          message: `The file-opening fee is ${profile.feeDue || 0} naira. Enter exactly that amount.`,
        });
      }
      if (!METHODS.includes(body.method)) {
        return respond(400, { error: "INVALID_METHOD", message: `Payment method must be one of: ${METHODS.join(", ")}` });
      }
      let reference = "";
      if (body.method !== "CASH") {
        reference = cleanText(body.reference, 3, 50);
        if (!reference) {
          return respond(400, { error: "REFERENCE_REQUIRED", message: "Enter the POS or transfer reference (3 to 50 characters)" });
        }
      }

      const date = lagosDate();
      const receiptNo = await nextReceiptNumber(date);
      const now = new Date().toISOString();
      const fee = { status: "PAID", amount, method: body.method, reference, receiptNo, paidAt: now };

      if (!(await activate(profile, fee, actor))) {
        return respond(409, { error: "ALREADY_PROCESSED", message: "This file was just processed by someone else" });
      }

      await dynamodb
        .put({
          TableName: TABLE,
          Item: {
            PK: `PAYMENT#${date}`,
            SK: `${now}#${receiptNo}`,
            receiptNo,
            status: "PAID",
            purpose: "FILE_OPENING",
            cardNumber: profile.cardNumber,
            registrationRef: profile.registrationRef,
            patientName: profile.displayName,
            amount,
            method: body.method,
            reference,
            cashierId: actor.id,
            cashierEmail: actor.email,
            createdAt: now,
          },
        })
        .promise();

      await audit(actor, "FILE_FEE_PAID", profile.cardNumber, { receiptNo, amount, method: body.method });
      return respond(200, {
        success: true,
        receiptNo,
        amount,
        method: body.method,
        paidAt: now,
        name: profile.displayName,
        cardNumber: profile.cardNumber,
      });
    }

    if (event.resource === "/cashier/files/{ref}/exemption") {
      const reason = body.reason;
      const note = cleanText(body.note, 3, 200);
      if (!note) {
        return respond(400, { error: "NOTE_REQUIRED", message: "Enter the membership number or the reason (3 to 200 characters)" });
      }
      if (reason === "INSURANCE_COVERED") {
        if (!INSURED_CATEGORIES.includes(profile.category)) {
          return respond(400, {
            error: "NOT_INSURED_CATEGORY",
            message: "Only HMO, NHIA or corporate files can be marked as covered. Ask a supervisor for a waiver.",
          });
        }
      } else if (reason === "WAIVER") {
        if (!isSupervisor) {
          return respond(403, { error: "SUPERVISOR_REQUIRED", message: "Only a supervisor can waive the fee" });
        }
      } else {
        return respond(400, { error: "INVALID_REASON", message: "Reason must be INSURANCE_COVERED or WAIVER" });
      }

      const fee = { status: "EXEMPT", reason, note, exemptedAt: new Date().toISOString() };
      if (!(await activate(profile, fee, actor))) {
        return respond(409, { error: "ALREADY_PROCESSED", message: "This file was just processed by someone else" });
      }
      await audit(actor, "FILE_FEE_EXEMPTED", profile.cardNumber, { reason, note });
      return respond(200, { success: true, name: profile.displayName, cardNumber: profile.cardNumber, reason });
    }

    return respond(404, { error: "NOT_FOUND", message: "Unknown route" });
  } catch (error) {
    console.error("Error in Cashier Lambda:", error);
    return respond(500, { error: "INTERNAL_ERROR", message: "Request failed, please try again" });
  }
};
