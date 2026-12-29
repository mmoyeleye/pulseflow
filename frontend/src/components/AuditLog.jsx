import { useEffect, useState } from "react";
import { listAudit } from "../services/api";

const ACTIONS = [
  "PATIENT_CHECKED_IN",
  "PATIENT_CALLED",
  "VISIT_COMPLETED",
  "PROFILE_CREATED",
  "FILE_FEE_PAID",
  "FILE_FEE_EXEMPTED",
  "VISIT_FEE_PAID",
  "VISIT_COVERAGE_CONFIRMED",
  "VISIT_FEE_WAIVED",
  "PAYMENT_VOIDED",
  "PIN_SET",
  "PIN_RESET",
  "PIN_LOCKED",
  "VISIT_BOOKED",
  "DUPLICATE_REVIEW_CLEARED",
  "DUPLICATE_REVIEW_LINKED",
];

const when = (iso) =>
  new Date(iso).toLocaleString("en-NG", { timeZone: "Africa/Lagos", dateStyle: "medium", timeStyle: "short" });

export default function AuditLog() {
  const [items, setItems] = useState(null);
  const [card, setCard] = useState("");
  const [action, setAction] = useState("");
  const [error, setError] = useState("");
  const [truncated, setTruncated] = useState(false);

  async function load(e) {
    if (e) e.preventDefault();
    setError("");
    try {
      const data = await listAudit({ card: card.trim(), action });
      setItems(data.items);
      setTruncated(data.truncated);
    } catch (err) {
      setError(err.message);
    }
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <section>
      <h2>Audit log</h2>
      <form onSubmit={load} style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <input placeholder="Card number (optional)" value={card} onChange={(e) => setCard(e.target.value)} />
        <select value={action} onChange={(e) => setAction(e.target.value)}>
          <option value="">All actions</option>
          {ACTIONS.map((a) => <option key={a} value={a}>{a}</option>)}
        </select>
        <button type="submit">Search</button>
      </form>
      {error && <p role="alert" style={{ color: "#b91c1c" }}>{error}</p>}
      {items && items.length === 0 && <p>No entries.</p>}
      {items && items.length > 0 && (
        <table style={{ borderCollapse: "collapse", marginTop: 12, width: "100%" }}>
          <thead>
            <tr>
              <th align="left">When (Lagos)</th>
              <th align="left">Who</th>
              <th align="left">Action</th>
              <th align="left">Card</th>
              <th align="left">Details</th>
            </tr>
          </thead>
          <tbody>
            {items.map((i) => (
              <tr key={i.auditId} style={{ borderTop: "1px solid #ddd" }}>
                <td>{when(i.at)}</td>
                <td>{i.actorEmail || i.actorId}</td>
                <td>{i.action}</td>
                <td>{i.cardNumber || ""}</td>
                <td>{i.detail ? JSON.stringify(i.detail) : ""}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {truncated && <p>Showing part of the log. Narrow it with a card number or action.</p>}
    </section>
  );
}
