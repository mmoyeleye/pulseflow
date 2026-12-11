const crypto = require("crypto");
const { v4: uuidv4 } = require("uuid");
const { normalizePhone, normalizeName, getProfile, putPhonePointer } = require("./profile");
const { encryptField } = require("./fieldcrypto");

const DEPT = "GOPD";
// Bump this when the privacy notice text changes; clients must send the current version.
const CONSENT_VERSION = "2026-12-v1";

const SEXES = ["MALE", "FEMALE", "OTHER"];
const ID_TYPES = ["NIN_SLIP", "PASSPORT", "DRIVERS_LICENCE", "VOTERS_CARD", "NONE"];
const CATEGORIES = ["SELF_PAY", "HMO", "NHIA", "CORPORATE", "REFERRAL", "OTHER"];

// ---------- validation ----------

// '' = not given, null = given but invalid, string = clean value
function cleanText(raw, min, max) {
  const s = typeof raw === "string" ? raw.trim().replace(/\s+/g, " ") : "";
  if (!s) return "";
  if (s.length < min || s.length > max) return null;
  return s;
}

function isValidDob(dob) {
  if (typeof dob !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(dob)) return false;
  const [y, m, d] = dob.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return false;
  if (y < 1900) return false;
  return date.getTime() <= Date.now();
}

function ageFromDob(dob, now = new Date()) {
  const [y, m, d] = dob.split("-").map(Number);
  let age = now.getUTCFullYear() - y;
  const beforeBirthday =
    now.getUTCMonth() + 1 < m || (now.getUTCMonth() + 1 === m && now.getUTCDate() < d);
  if (beforeBirthday) age -= 1;
  return age;
}

function validateContact(raw, key, errors, required) {
  const c = raw && typeof raw === "object" ? raw : {};
  const anyGiven = c.name || c.phone || c.relationship;
  if (!required && !anyGiven) return null;
  const name = normalizeName(c.name);
  const phone = normalizePhone(c.phone);
  const relationship = cleanText(c.relationship, 2, 50);
  if (!name) errors[`${key}.name`] = "Enter a valid name";
  if (!phone) errors[`${key}.phone`] = "Enter a valid Nigerian mobile number";
  if (!relationship) errors[`${key}.relationship`] = "Enter the relationship";
  return name && phone && relationship ? { name, relationship, phone } : null;
}

function validate(body, requireEmail = false) {
  const errors = {};

  const fullName = normalizeName(body.fullName);
  if (!fullName) errors.fullName = "Name must be 2 to 100 letters (spaces, apostrophes, hyphens and full stops allowed)";

  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  if (requireEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    errors.email = "Enter a valid email address";
  } else if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    errors.email = "Enter a valid email address";
  }

  const dob = isValidDob(body.dob) ? body.dob : null;
  if (!dob) errors.dob = "Enter a valid date of birth that is not in the future";
  const age = dob ? ageFromDob(dob) : null;

  const sex = SEXES.includes(body.sex) ? body.sex : null;
  if (!sex) errors.sex = "Select sex";

  const phone = normalizePhone(body.phone);
  if (!phone) errors.phone = "Enter a valid Nigerian mobile number, for example 08012345678";

  let altPhone = null;
  if (body.altPhone) {
    altPhone = normalizePhone(body.altPhone);
    if (!altPhone) errors.altPhone = "Enter a valid Nigerian mobile number or leave it empty";
  }

  const address = cleanText(body.address, 5, 300);
  if (!address) errors.address = "Enter the residential address (5 to 300 characters)";

  const occupation = cleanText(body.occupation, 2, 100);
  if (occupation === null) errors.occupation = "Occupation must be 2 to 100 characters";

  let nin = "";
  if (body.nin) {
    nin = String(body.nin).replace(/\s+/g, "");
    if (!/^\d{11}$/.test(nin)) {
      errors.nin = "NIN must be 11 digits, or leave it empty";
      nin = "";
    }
  }

  const idType = ID_TYPES.includes(body.idType) ? body.idType : null;
  if (!idType) errors.idType = "Select the means of identification (or None)";

  const category = CATEGORIES.includes(body.category) ? body.category : null;
  if (!category) errors.category = "Select the patient category";

  const conditions = cleanText(body.conditions, 2, 500);
  if (conditions === null) errors.conditions = "Keep this under 500 characters";
  const allergies = cleanText(body.allergies, 2, 500);
  if (allergies === null) errors.allergies = "Keep this under 500 characters";

  const isMinor = age !== null && age < 18;
  const guardian = validateContact(body.guardian, "guardian", errors, isMinor);
  const emergencyContact = validateContact(body.emergencyContact, "emergencyContact", errors, true);

  if (body.consentVersion !== CONSENT_VERSION) {
    errors.consentVersion = "The privacy notice was updated. Reload the page and read it again.";
  }
  if (body.consentAccepted !== true) {
    errors.consentAccepted = "Consent to the privacy notice is required to open a file";
  }
  const hasHealthInfo = Boolean(conditions || allergies);
  if (hasHealthInfo && body.healthDataConsent !== true) {
    errors.healthDataConsent = "Separate consent is required to record health information";
  }

  const phones = [phone, altPhone].filter(Boolean);

  return {
    errors,
    value: {
      fullName, dob, age, sex, email, phone, altPhone, phones, address,
      occupation: occupation || "",
      nin, idType, category,
      conditions: conditions || "",
      allergies: allergies || "",
      guardian, emergencyContact,
      healthDataConsent: hasHealthInfo ? body.healthDataConsent === true : false,
    },
  };
}

// ---------- duplicate detection ----------

function normName(n) {
  return String(n || "")
    .toLowerCase()
    .replace(/[^a-z ]/g, "")
    .split(/\s+/)
    .filter(Boolean)
    .sort() // name order varies (surname first or last)
    .join(" ");
}

function levenshtein(a, b) {
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      dp[i][j] = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    }
  }
  return dp[a.length][b.length];
}

function nameSimilarity(a, b) {
  const na = normName(a);
  const nb = normName(b);
  if (!na || !nb) return 0;
  return 1 - levenshtein(na, nb) / Math.max(na.length, nb.length);
}

async function queryPointers(db, table, pk) {
  const res = await db
    .query({
      TableName: table,
      KeyConditionExpression: "PK = :pk AND begins_with(SK, :sk)",
      ExpressionAttributeValues: { ":pk": pk, ":sk": "CARD#" },
    })
    .promise();
  return res.Items || [];
}

// Returns candidates, strongest first. strong = almost certainly the same person:
// the same NIN, or the same date of birth + similar name + same phone.
async function findCandidates(db, table, value, ninHash) {
  const found = new Map(); // cardNumber -> { nin, dob, phone }
  const mark = (card, key) => {
    if (!found.has(card)) found.set(card, { nin: false, dob: false, phone: false });
    found.get(card)[key] = true;
  };

  if (ninHash) {
    for (const p of await queryPointers(db, table, `NIN#${ninHash}`)) mark(p.cardNumber, "nin");
  }
  for (const p of await queryPointers(db, table, `DOB#${value.dob}`)) {
    if (nameSimilarity(p.displayName, value.fullName) >= 0.8) mark(p.cardNumber, "dob");
  }
  for (const phone of value.phones) {
    for (const p of await queryPointers(db, table, `PHONE#${phone}`)) {
      if (nameSimilarity(p.displayName, value.fullName) >= 0.7) mark(p.cardNumber, "phone");
    }
  }

  const candidates = [];
  for (const [cardNumber, f] of Array.from(found).slice(0, 5)) {
    const profile = await getProfile(db, table, cardNumber);
    if (!profile) continue;
    const reasons = [];
    if (f.nin) reasons.push("Same NIN");
    if (f.dob) reasons.push("Same date of birth and a very similar name");
    if (f.phone) reasons.push("Same phone number and a similar name");
    candidates.push({
      cardNumber,
      displayName: profile.displayName,
      dob: profile.dob || null,
      sex: profile.sex || null,
      fileStatus: profile.fileStatus || "ACTIVE",
      registrationRef: profile.registrationRef || null,
      reasons,
      strong: f.nin || (f.dob && f.phone),
    });
  }
  candidates.sort((x, y) => Number(y.strong) - Number(x.strong));
  return candidates;
}

// ---------- creating the file ----------

function generateRef() {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = crypto.randomBytes(6);
  let code = "";
  for (const b of bytes) code += alphabet[b % alphabet.length];
  return `REG-${code}`;
}

// Reserve a unique registration reference for a new file (the code the patient takes to the cashier)
async function reserveRef(db, table, cardNumber, firstRef) {
  let ref = firstRef;
  for (let i = 0; i < 5; i++) {
    try {
      await db
        .put({
          TableName: table,
          Item: { PK: `REF#${ref}`, SK: "REF", cardNumber, registrationRef: ref },
          ConditionExpression: "attribute_not_exists(PK)",
        })
        .promise();
      if (ref !== firstRef) {
        await db
          .update({
            TableName: table,
            Key: { PK: `CARD#${cardNumber}`, SK: "PROFILE" },
            UpdateExpression: "SET registrationRef = :r",
            ExpressionAttributeValues: { ":r": ref },
          })
          .promise();
      }
      return ref;
    } catch (err) {
      if (err.code !== "ConditionalCheckFailedException") throw err;
      ref = generateRef();
    }
  }
  throw new Error("Could not generate a unique registration reference");
}

function generateCardNumber() {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = crypto.randomBytes(6);
  let code = "";
  for (const b of bytes) code += alphabet[b % alphabet.length];
  return `${DEPT}-${code}`;
}

async function createPatientFile(db, table, value, ninHash, ctx) {
  const now = new Date().toISOString();

  const ninEnc = value.nin ? await encryptField(value.nin) : undefined;
  const conditionsEnc = value.conditions ? await encryptField(value.conditions) : undefined;
  const allergiesEnc = value.allergies ? await encryptField(value.allergies) : undefined;

  for (let attempt = 0; attempt < 5; attempt++) {
    const cardNumber = generateCardNumber();
    const profile = {
      PK: `CARD#${cardNumber}`,
      SK: "PROFILE",
      patientId: uuidv4(),
      cardNumber,
      displayName: value.fullName,
      dob: value.dob,
      sex: value.sex,
      phones: value.phones,
      address: value.address,
      occupation: value.occupation || undefined,
      email: value.email || undefined,
      ownerId: ctx.ownerId || undefined,
      ownerEmail: ctx.ownerEmail || undefined,
      idType: value.idType,
      category: value.category,
      ninEnc,
      ninLast4: value.nin ? value.nin.slice(-4) : undefined,
      conditionsEnc,
      allergiesEnc,
      guardian: value.guardian || undefined,
      emergencyContact: value.emergencyContact,
      consent: {
        version: CONSENT_VERSION,
        acceptedAt: now,
        channel: ctx.source === "SELF" ? "SELF_SERVICE" : "STAFF_ASSISTED",
        recordedBy: ctx.actor ? ctx.actor.id : null,
        healthDataConsent: value.healthDataConsent,
      },
      source: ctx.source,
      verified: ctx.verified,
      // The card number exists but stays hidden and unusable until the file-opening fee
      // is paid or exempted at the cashier. Check-in rejects files that are not ACTIVE.
      fileStatus: "PENDING_PAYMENT",
      registrationRef: generateRef(),
      feeDue: Number(process.env.FILE_FEE_NAIRA || 0),
      reviewStatus: ctx.possibleDuplicates && ctx.possibleDuplicates.length ? "PENDING_REVIEW" : "NONE",
      createdAt: now,
      createdBy: ctx.actor ? ctx.actor.id : null,
    };

    try {
      await db
        .put({
          TableName: table,
          Item: profile,
          ConditionExpression: "attribute_not_exists(PK)",
        })
        .promise();
    } catch (err) {
      if (err.code === "ConditionalCheckFailedException") continue; // card collision, retry
      throw err;
    }

    const pointerWrites = value.phones.map((p) => putPhonePointer(db, table, p, cardNumber, value.fullName));
    if (ctx.ownerEmail) {
      pointerWrites.push(
        db
          .put({
            TableName: table,
            Item: {
              PK: `EMAIL#${ctx.ownerEmail}`,
              SK: `CARD#${cardNumber}`,
              cardNumber,
              ownerId: ctx.ownerId,
              displayName: value.fullName,
            },
          })
          .promise(),
      );
    }
    pointerWrites.push(
      db
        .put({
          TableName: table,
          Item: { PK: `DOB#${value.dob}`, SK: `CARD#${cardNumber}`, cardNumber, displayName: value.fullName },
        })
        .promise(),
    );
    if (ninHash) {
      pointerWrites.push(
        db
          .put({
            TableName: table,
            Item: { PK: `NIN#${ninHash}`, SK: `CARD#${cardNumber}`, cardNumber, displayName: value.fullName },
          })
          .promise(),
      );
    }
    if (ctx.possibleDuplicates && ctx.possibleDuplicates.length) {
      // Background review item for the records officer; the patient is not held up
      pointerWrites.push(
        db
          .put({
            TableName: table,
            Item: {
              PK: "REVIEW#DUPLICATES",
              SK: `CARD#${cardNumber}`,
              cardNumber,
              status: "OPEN",
              candidates: ctx.possibleDuplicates,
              createdAt: now,
            },
          })
          .promise(),
      );
    }
    await Promise.all(pointerWrites);
    profile.registrationRef = await reserveRef(db, table, cardNumber, profile.registrationRef);
    return profile;
  }
  throw new Error("Could not generate a unique card number");
}

// ---------- audit ----------

async function audit(db, table, { actor, action, cardNumber, detail }) {
  try {
    await db
      .put({
        TableName: table,
        Item: {
          auditId: uuidv4(),
          at: new Date().toISOString(),
          actorId: actor ? actor.id : "PUBLIC",
          actorEmail: actor ? actor.email : null,
          action,
          cardNumber: cardNumber || null,
          detail: detail || null,
        },
      })
      .promise();
  } catch (err) {
    console.error("AUDIT_WRITE_FAILED", action, err);
  }
}

module.exports = {
  CONSENT_VERSION,
  validate,
  ageFromDob,
  nameSimilarity,
  findCandidates,
  createPatientFile,
  audit,
};
