import { useState } from "react";
import { checkInVisit } from "../services/api";

const REASON_SUGGESTIONS = [
  "General consultation",
  "Follow-up visit",
  "Test results review",
  "Prescription refill",
  "Medical report or certificate",
];

export default function ReceptionCheckIn() {
  const [cardNumber, setCardNumber] = useState("");
  const [phone, setPhone] = useState("");
  const [patientType, setPatientType] = useState("CASH");
  const [visitReason, setVisitReason] = useState("");
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      const payload = { cardNumber: cardNumber.trim(), patientType, visitReason };
      if (phone.trim()) payload.phone = phone.trim();
      setResult(await checkInVisit(payload));
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  function reset() {
    setCardNumber("");
    setPhone("");
    setPatientType("CASH");
    setVisitReason("");
    setResult(null);
    setError("");
  }

  if (result) {
    return (
      <section style={{ maxWidth: 460 }}>
        <h2>Patient checked in</h2>
        <p>Queue number: <strong>{result.queueNumber}</strong></p>
        <p>Card number: <strong>{result.cardNumber}</strong></p>
        <p>Reason: {result.visitReason}</p>
        <button onClick={reset}>Next patient</button>
      </section>
    );
  }

  return (
    <section style={{ maxWidth: 460 }}>
      <h2>Register a visit</h2>
      <p>New patient? Use "New patient" first to open their file and get a card number.</p>
      <form onSubmit={submit} style={{ display: "grid", gap: 12 }}>
        <label>
          Card number
          <input placeholder="GOPD-XXXXXX" value={cardNumber} required
            onChange={(e) => setCardNumber(e.target.value)} />
        </label>

        <label>
          New phone number (optional, adds it to the file)
          <input type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} />
        </label>

        <label>
          Patient type
          <select value={patientType} onChange={(e) => setPatientType(e.target.value)}>
            <option value="CASH">Cash</option>
            <option value="NHIA">NHIA</option>
            <option value="HMO">HMO</option>
            <option value="EMERGENCY">Emergency</option>
          </select>
        </label>

        <label>
          Reason for visit
          <input list="visit-reasons" value={visitReason} required minLength={3} maxLength={200}
            onChange={(e) => setVisitReason(e.target.value)} />
          <datalist id="visit-reasons">
            {REASON_SUGGESTIONS.map((r) => <option key={r} value={r} />)}
          </datalist>
        </label>

        {error && <p role="alert" style={{ color: "#b91c1c" }}>{error}</p>}
        <button type="submit" disabled={busy}>{busy ? "Please wait…" : "Check in"}</button>
      </form>
    </section>
  );
}
