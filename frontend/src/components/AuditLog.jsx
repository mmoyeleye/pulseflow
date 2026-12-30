import { useEffect, useMemo, useState } from "react";
import { listAudit } from "../services/api";

// What each action means, in plain words, and which group it belongs to.
const GROUPS = {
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

function who(item) {
  if (item.actorId === "PUBLIC") return "A patient";
  const mail = item.actorEmail || "";
  return mail ? mail.split("@")[0] : "A staff member";
}

function describe(item) {
  const rule = RULES[item.action];
  const d = item.detail || {};
  if (!rule) return { group: "files", text: `${who(item)}: ${String(item.action).toLowerCase().replace(/_/g, " ")}` };
  let text;
  try {
    text = rule[1](d);
  } catch (e) {
    text = String(item.action).toLowerCase().replace(/_/g, " ");
  }
  return { group: rule[0], text: `${who(item)} ${text}` };
}

const dayOf = (iso) =>
  new Date(iso).toLocaleDateString("en-NG", { timeZone: "Africa/Lagos", weekday: "long", day: "numeric", month: "long", year: "numeric" });
const timeOf = (iso) =>
  new Date(iso).toLocaleTimeString("en-NG", { timeZone: "Africa/Lagos", hour: "2-digit", minute: "2-digit" });

const GROUP_BADGE = { files: "info", money: "ok", visits: "", emergency: "bad", security: "warn", review: "warn", settings: "info" };

export default function AuditLog() {
  const [items, setItems] = useState(null);
  const [card, setCard] = useState("");
  const [group, setGroup] = useState("");
  const [error, setError] = useState("");
  const [truncated, setTruncated] = useState(false);
  const [searched, setSearched] = useState("");

  async function load(e) {
    if (e) e.preventDefault();
    setError("");
    try {
      const data = await listAudit({ card: card.trim().toUpperCase() });
      setItems(data.items);
      setTruncated(data.truncated);
      setSearched(card.trim().toUpperCase());
    } catch (err) {
      setError(err.message);
    }
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const rows = useMemo(() => {
    if (!items) return [];
    return items
      .map((i) => ({ ...i, ...describe(i) }))
      .filter((i) => !group || i.group === group)
      .sort((a, b) => String(b.at).localeCompare(String(a.at)));
  }, [items, group]);

  // With a card number searched, show that patient's file history from first event to last
  const timeline = Boolean(searched);
  const ordered = timeline ? [...rows].reverse() : rows;
  const byDay = [];
  if (!timeline) {
    for (const r of ordered) {
      const day = dayOf(r.at);
      if (!byDay.length || byDay[byDay.length - 1].day !== day) byDay.push({ day, rows: [] });
      byDay[byDay.length - 1].rows.push(r);
    }
  }

  const Row = ({ r }) => (
    <li>
      <div className="row" style={{ gap: 8 }}>
        <span className="muted" style={{ minWidth: 48 }}>{timeline ? new Date(r.at).toLocaleDateString("en-NG", { timeZone: "Africa/Lagos", day: "numeric", month: "short" }) + " " : ""}{timeOf(r.at)}</span>
        <span className={"badge " + (GROUP_BADGE[r.group] || "")}>{GROUPS[r.group]}</span>
      </div>
      <div style={{ marginTop: 4 }}>{r.text}{!timeline && r.cardNumber ? <span className="muted"> · file {r.cardNumber}</span> : null}</div>
      <details style={{ marginTop: 4, border: 0, padding: 0, background: "none" }}>
        <summary className="muted" style={{ fontWeight: 400, fontSize: "0.85rem" }}>Technical details</summary>
        <pre style={{ margin: "6px 0 0", fontSize: 12, whiteSpace: "pre-wrap", color: "var(--muted)" }}>
          {JSON.stringify({ action: r.action, by: r.actorEmail || r.actorId, card: r.cardNumber, ...r.detail }, null, 2)}
        </pre>
      </details>
    </li>
  );

  return (
    <section className="stack">
      <div>
        <h2 style={{ marginBottom: 4 }}>Activity log</h2>
        <p className="muted" style={{ margin: 0 }}>
          Everything staff and patients do on files, payments and the queue, in order. Search a card number to follow one patient's file from start to finish.
        </p>
      </div>
      <form onSubmit={load} className="row">
        <input style={{ maxWidth: 240 }} placeholder="Card number, e.g. GOPD-AB12CD" value={card} onChange={(e) => setCard(e.target.value)} />
        <select style={{ maxWidth: 220 }} value={group} onChange={(e) => setGroup(e.target.value)} aria-label="Type of activity">
          <option value="">All activity</option>
          {Object.entries(GROUPS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <button type="submit" className="btn-primary">Search</button>
        {searched && (
          <button type="button" onClick={() => { setCard(""); setSearched(""); setTimeout(() => load(), 0); }}>Clear search</button>
        )}
      </form>

      {error && <p role="alert" className="alert">{error}</p>}
      {items && rows.length === 0 && <p className="muted">Nothing found.</p>}

      {timeline && rows.length > 0 && (
        <div className="card">
          <h3>File history for {searched}</h3>
          <ul className="timeline">{ordered.map((r) => <Row key={r.auditId} r={r} />)}</ul>
        </div>
      )}

      {!timeline && byDay.map((d) => (
        <div key={d.day} className="card">
          <h3>{d.day}</h3>
          <ul className="timeline">{d.rows.map((r) => <Row key={r.auditId} r={r} />)}</ul>
        </div>
      ))}

      {truncated && <p className="alert warn">Showing part of the log. Search a card number or pick a type of activity to narrow it.</p>}
    </section>
  );
}
