import { useEffect, useState } from "react";
import { checkInVisit, getVisitTypes, resetPin } from "../services/api";

export default function ReceptionCheckIn() {
  const [types, setTypes] = useState([]);
  const [cardNumber, setCardNumber] = useState("");
  const [phone, setPhone] = useState("");
  const [patientType, setPatientType] = useState("CASH");
  const [purpose, setPurpose] = useState("");
  const [note, setNote] = useState("");
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const [pinCard, setPinCard] = useState("");
  const [pinMessage, setPinMessage] = useState("");

  useEffect(() => {
    getVisitTypes().then((d) => setTypes(d.purposes)).catch(() => {});
  }, []);

  async function submit(e) {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      const payload = { cardNumber: cardNumber.trim(), patientType, purpose, note };
      if (phone.trim()) payload.phone = phone.trim();
      setResult(await checkInVisit(payload));
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function doResetPin(e) {
    e.preventDefault();
    setPinMessage("");
    try {
      const r = await resetPin(pinCard.trim().toUpperCase());
      setPinMessage(r.message);
      setPinCard("");
    } catch (err) {
      setPinMessage(err.message);
    }
  }

  function reset() {
    setCardNumber("");
    setPhone("");
    setPatientType("CASH");
    setPurpose("");
    setNote("");
    setResult(null);
    setError("");
  }

  if (result) {
    return (
      <section style={{ maxWidth: 460 }}>
        <h2>Patient checked in</h2>
        <p>Queue number: <strong>{result.queueNumber}</strong> · Visit reference: <strong>{result.visitRef}</strong></p>
        <p>Card number: <strong>{result.cardNumber}</strong></p>
        <p>Visit: {result.purposeLabel}</p>
        {result.paymentStatus === "PENDING_PAYMENT" && (
          <p><strong>Send the patient to the cashier</strong> to pay ₦{result.feeDue}. They cannot be called before that.</p>
        )}
        {result.paymentStatus === "PENDING_COVERAGE" && (
          <p><strong>Send the patient to the verification desk</strong> to confirm their insurance.</p>
        )}
        {result.paymentStatus === "NOT_REQUIRED" && <p>Emergency: no payment needed before treatment.</p>}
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
          Purpose of visit
          <select value={purpose} required onChange={(e) => setPurpose(e.target.value)}>
            <option value="">Select…</option>
            {types.map((t) => <option key={t.key} value={t.key}>{t.label} (₦{t.fee})</option>)}
          </select>
        </label>

        <label>
          Note (optional)
          <input value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} />
        </label>

        {error && <p role="alert" style={{ color: "#b91c1c" }}>{error}</p>}
        <button type="submit" disabled={busy}>{busy ? "Please wait…" : "Check in"}</button>
      </form>

      <hr style={{ margin: "24px 0" }} />
      <h3>Reset a patient's PIN</h3>
      <p>Only after checking the patient's ID in person. They will set a new PIN themselves from "My file".</p>
      <form onSubmit={doResetPin} style={{ display: "flex", gap: 8 }}>
        <input placeholder="Card number" value={pinCard} required onChange={(e) => setPinCard(e.target.value)} />
        <button type="submit">Reset PIN</button>
      </form>
      {pinMessage && <p>{pinMessage}</p>}
    </section>
  );
}
