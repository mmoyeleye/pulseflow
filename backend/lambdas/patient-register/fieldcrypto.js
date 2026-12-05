// Field-level encryption for sensitive fields (NIN, conditions, allergies).
// AES-256-GCM with a 32-byte key kept in SSM Parameter Store (SecureString),
// never in the code or the template. A blind index lets us find duplicate NINs
// without storing the NIN in readable form.
const crypto = require("crypto");
const AWS = require("aws-sdk");

const ssm = new AWS.SSM();
let keyPromise = null;

function getKey() {
  if (!keyPromise) {
    keyPromise = ssm
      .getParameter({ Name: process.env.FIELD_KEY_PARAM, WithDecryption: true })
      .promise()
      .then((res) => {
        const key = Buffer.from(res.Parameter.Value, "base64");
        if (key.length !== 32) throw new Error("Field key must be 32 bytes, base64 encoded");
        return key;
      })
      .catch((err) => {
        keyPromise = null; // retry on the next request
        throw err;
      });
  }
  return keyPromise;
}

async function encryptField(plain) {
  const key = await getKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const ct = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return ["v1", iv.toString("base64"), tag.toString("base64"), ct.toString("base64")].join(":");
}

async function decryptField(blob) {
  const key = await getKey();
  const [version, iv, tag, ct] = String(blob).split(":");
  if (version !== "v1") throw new Error("Unknown ciphertext version");
  const decipher = crypto.createDecipheriv("aes-256-gcm", key, Buffer.from(iv, "base64"));
  decipher.setAuthTag(Buffer.from(tag, "base64"));
  return Buffer.concat([decipher.update(Buffer.from(ct, "base64")), decipher.final()]).toString("utf8");
}

async function blindIndex(value) {
  const key = await getKey();
  const indexKey = crypto.createHmac("sha256", key).update("pulseflow-blind-index").digest();
  return crypto.createHmac("sha256", indexKey).update(value).digest("hex");
}

module.exports = { encryptField, decryptField, blindIndex };
