// Plain-language descriptions of audit events, shared by the activity log and My account.

// What each action means, in plain words, and which group it belongs to.
export const GROUPS = {
  files: "Patient files",
  money: "Payments",
  visits: "Visits and queue",
  emergency: "Emergency",
  security: "PINs and access",
  review: "Duplicate review",
  settings: "Settings",
};

const naira = (n) => (n === undefined || n === null ? "" : "₦" + Number(n).toLocaleString("en-NG"));

const RULES = {
  PROFILE_CREATED: ["files", (d) =>
    `opened a patient file${d.source === "SELF" ? " online" : d.source === "RECEPTION" ? " at the reception desk" : ""}` +
    (d.possibleDuplicates && d.possibleDuplicates.length ? ". It was flagged as a possible duplicate for review" : "")],
  FILE_FEE_PAID: ["money", (d) => `recorded the file-opening fee of ${naira(d.amount)} (${d.method}), receipt ${d.receiptNo}`],
  FILE_FEE_EXEMPTED: ["money", (d) => `marked the file-opening fee as ${String(d.reason || "exempt").toLowerCase().replace(/_/g, " ")}${d.note ? ": " + d.note : ""}`],
  VISIT_FEE_PAID: ["money", (d) => `recorded the visit fee of ${naira(d.amount)} (${d.method}), receipt ${d.receiptNo}, visit ${d.visitRef}`],
  VISIT_COVERAGE_CONFIRMED: ["money", (d) => `confirmed insurance cover for visit ${d.visitRef}${d.note ? " (" + d.note + ")" : ""}`],
  VISIT_FEE_WAIVED: ["money", (d) => `waived the fee for visit ${d.visitRef}${d.note ? ": " + d.note : ""}`],
  PAYMENT_VOIDED: ["money", (d) => `voided receipt ${d.receiptNo} (${naira(d.amount)})${d.reason ? ". Reason: " + d.reason : ""}`],
  PATIENT_CHECKED_IN: ["visits", (d) =>
    `registered a visit${d.purpose ? " for " + String(d.purpose).toLowerCase().replace(/_/g, " ") : ""}, queue number ${d.queueNumber}` +
    (d.paymentStatus ? `, payment status ${String(d.paymentStatus).toLowerCase().replace(/_/g, " ")}` : "") +
    (d.source === "PATIENT_ACCOUNT" ? " (booked from the patient's account)" : "")],
  VISIT_BOOKED: ["visits", (d) => `booked a visit from the phone (${String(d.purpose || "").toLowerCase().replace(/_/g, " ")}), reference ${d.visitRef}`],
  PATIENT_CALLED: ["visits", (d) => `called the patient to be seen (queue number ${d.queueNumber})`],
  VISIT_COMPLETED: ["visits", (d) => `completed the consultation (queue number ${d.queueNumber})`],
  EMERGENCY_REGISTERED: ["emergency", (d) => `registered an emergency patient with no file: ${d.description}. Queue number ${d.queueNumber}, visit ${d.visitRef}`],
  EMERGENCY_LINKED: ["emergency", (d) => `linked emergency visit ${d.visitRef} to the patient's file${d.fileStatus && d.fileStatus !== "ACTIVE" ? " (file fee still due)" : ""}`],
  PIN_SET: ["security", () => "set a PIN for phone booking"],
  PIN_RESET: ["security", () => "reset the patient's PIN"],
  PIN_LOCKED: ["security", () => "had phone booking locked after too many wrong PIN attempts"],
  DUPLICATE_REVIEW_CLEARED: ["review", () => "reviewed a possible duplicate and confirmed these are different people"],
  DUPLICATE_REVIEW_LINKED: ["review", (d) => `merged a duplicate file into ${d.mainFile || "the main file"}`],
  FEES_UPDATED: ["settings", (d) =>
    "changed visit fees: " +
    Object.entries(d.changes || {}).map(([k, c]) => `${k.toLowerCase().replace(/_/g, " ")} ${naira(c.from)} to ${naira(c.to)}`).join(", ")],
};

function who(item, viewerId) {
  if (viewerId && item.actorId === viewerId) return "You";
  if (item.actorId === "PUBLIC") return "A patient";
  const mail = item.actorEmail || "";
  return mail ? mail.split("@")[0] : "A staff member";
}

export function describe(item, viewerId) {
  const rule = RULES[item.action];
  const d = item.detail || {};
  if (!rule) return { group: "files", text: `${who(item, viewerId)}: ${String(item.action).toLowerCase().replace(/_/g, " ")}` };
  let text;
  try {
    text = rule[1](d);
  } catch (e) {
    text = String(item.action).toLowerCase().replace(/_/g, " ");
  }
  return { group: rule[0], text: `${who(item, viewerId)} ${text}` };
}

