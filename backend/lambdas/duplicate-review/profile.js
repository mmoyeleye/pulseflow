// Shared patient-file helpers. Identical copies live in checkin/ and patient-register/.
// A patient file is keyed by CARD NUMBER. Phone numbers are details on the file,
// found through PHONE# pointer items.

const CARD_RE = /^GOPD-[A-Z0-9]{6}$/;

function normalizePhone(raw) {
  if (typeof raw !== "string") return null;
  const digits = raw.replace(/[\s\-()]/g, "");
  const match = digits.match(/^(?:\+?234|0)([789][01]\d{8})$/);
  return match ? "0" + match[1] : null;
}

function normalizeName(raw) {
  if (typeof raw !== "string") return null;
  const name = raw.trim().replace(/\s+/g, " ");
  if (name.length < 2 || name.length > 100) return null;
  if (!/^[A-Za-z][A-Za-z '\-.]*$/.test(name)) return null;
  return name;
}

function normalizeCard(raw) {
  if (typeof raw !== "string") return null;
  const card = raw.trim().toUpperCase();
  return CARD_RE.test(card) ? card : null;
}

async function getProfile(db, table, cardNumber) {
  const res = await db
    .get({ TableName: table, Key: { PK: `CARD#${cardNumber}`, SK: "PROFILE" } })
    .promise();
  return res.Item || null;
}

async function putPhonePointer(db, table, phone, cardNumber, name) {
  await db
    .put({
      TableName: table,
      Item: {
        PK: `PHONE#${phone}`,
        SK: `CARD#${cardNumber}`,
        cardNumber,
        displayName: name,
      },
    })
    .promise();
}

async function addPhone(db, table, profile, phone) {
  if ((profile.phones || []).includes(phone)) return;
  try {
    await db
      .update({
        TableName: table,
        Key: { PK: `CARD#${profile.cardNumber}`, SK: "PROFILE" },
        UpdateExpression: "SET phones = list_append(if_not_exists(phones, :empty), :p)",
        ConditionExpression: "attribute_exists(PK) AND NOT contains(phones, :phone)",
        ExpressionAttributeValues: { ":p": [phone], ":phone": phone, ":empty": [] },
      })
      .promise();
  } catch (err) {
    if (err.code !== "ConditionalCheckFailedException") throw err;
  }
  await putPhonePointer(db, table, phone, profile.cardNumber, profile.displayName);
}

module.exports = {
  normalizePhone,
  normalizeName,
  normalizeCard,
  getProfile,
  putPhonePointer,
  addPhone,
};
