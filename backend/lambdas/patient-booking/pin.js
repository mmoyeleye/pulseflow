const crypto = require("crypto");

// 4 to 6 digits, not all the same digit, not a straight run like 1234 or 4321
function validatePinFormat(pin) {
  if (typeof pin !== "string" || !/^\d{4,6}$/.test(pin)) return "The PIN must be 4 to 6 digits";
  if (/^(\d)\1+$/.test(pin)) return "Choose a PIN that is not all the same digit";
  if ("0123456789".includes(pin) || "9876543210".includes(pin)) return "Choose a PIN that is not a straight run of digits";
  return null;
}

function hashPin(pin) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(pin, salt, 32);
  return { pinSalt: salt.toString("base64"), pinHash: hash.toString("base64") };
}

function verifyPin(pin, pinSalt, pinHash) {
  if (typeof pin !== "string" || !pinSalt || !pinHash) return false;
  const expected = Buffer.from(pinHash, "base64");
  const actual = crypto.scryptSync(pin, Buffer.from(pinSalt, "base64"), 32);
  return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
}

module.exports = { validatePinFormat, hashPin, verifyPin };
