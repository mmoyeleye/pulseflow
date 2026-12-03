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
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [patientType, setPatientType] = useState("CASH");
  const [visitReason, setVisitReason] = useState("");
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const hasCard = cardNumber.trim() !== "";

  async function submit(e) {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      const payload = { patientType, visitReason };
      if (hasCard) payload.cardNumber = cardNumber.trim();
      if (name.trim()) payload.name = name.trim();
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
    setName("");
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
        <p>Card number: <strong>{result.cardNumber}</strong>{" "}
          {result.returningPatient ? "(existing file)" : "(new file opened)"}</p>
        <p>Reason: {result.visitReason}</p>
        <button onClick={reset}>Next patient</button>
      </section>
    );
  }

  return (
    <section style={{ maxWidth: 460 }}>
      <h2>Register a visit</h2>
      <form onSubmit={submit} style={{ display: "grid", gap: 12 }}>
        <label>
          Card number (if the patient has one)
          <input
            placeholder="GOPD-XXXXXX"
            value={cardNumber}
            onChange={(e) => setCardNumber(e.target.value)}
          />
        </label>

        <label>
          Full name {hasCard ? "(optional)" : "(required for a new file)"}
          <input value={name} required={!hasCard} onChange={(e) => setName(e.target.value)} />
        </label>

        <label>
          Phone number {hasCard ? "(optional, adds a new number to the file)" : "(required for a new file)"}
          <input type="tel" value={phone} required={!hasCard} onChange={(e) => setPhone(e.target.value)} />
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
          <input
            list="visit-reasons"
            value={visitReason}
            required
            minLength={3}
            maxLength={200}
            onChange={(e) => setVisitReason(e.target.value)}
          />
          <datalist id="visit-reasons">
            {REASON_SUGGESTIONS.map((r) => (
              <option key={r} value={r} />
            ))}
          </datalist>
        </label>

        {error && <p role="alert" style={{ color: "#b91c1c" }}>{error}</p>}
        <button type="submit" disabled={busy}>{busy ? "Please wait…" : "Check in"}</button>
      </form>
    </section>
  );
}
