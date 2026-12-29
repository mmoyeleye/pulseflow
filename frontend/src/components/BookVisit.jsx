import { useEffect, useState } from "react";
import { getVisitTypes, bookVisit } from "../services/api";

export default function BookVisit() {
  const [types, setTypes] = useState([]);
  const [cardNumber, setCardNumber] = useState("");
  const [pin, setPin] = useState("");
  const [purpose, setPurpose] = useState("");
  const [note, setNote] = useState("");
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    getVisitTypes().then((d) => setTypes(d.purposes)).catch(() => {});
  }, []);

  async function submit(e) {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      setResult(await bookVisit(cardNumber.trim().toUpperCase(), pin, purpose, note));
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  if (result) {
    return (
      <main className="page-content" style={{ maxWidth: 460, margin: "0 auto" }}>
        <h2>Your visit is booked</h2>
        <p>Visit reference:</p>
        <p style={{ fontSize: 28, fontWeight: "bold", letterSpacing: 2 }}>{result.visitRef}</p>
        <p>Queue number: <strong>{result.queueNumber}</strong> · {result.purposeLabel}</p>
        <p>
          People ahead of you: {result.peopleAhead}. Estimated wait: about{" "}
          {result.estimatedWaitMinutes.low} to {result.estimatedWaitMinutes.high} minutes.
        </p>
        {result.paymentStatus === "PENDING_PAYMENT" && <p>Fee: <strong>₦{result.feeDue}</strong></p>}
        <p>{result.instructions}</p>
        <p>Use "Check my place" with your card number to follow the queue.</p>
      </main>
    );
  }

  return (
    <main className="page-content" style={{ maxWidth: 460, margin: "0 auto" }}>
      <h2>Book a visit</h2>
      <p>You need your card number and PIN. No PIN yet? Set one under "My file" after reception has confirmed you in person.</p>
      <form onSubmit={submit} style={{ display: "grid", gap: 12 }}>
        <input placeholder="Card number (GOPD-XXXXXX)" value={cardNumber} required
          onChange={(e) => setCardNumber(e.target.value)} />
        <input type="password" inputMode="numeric" placeholder="PIN" value={pin} required
          minLength={4} maxLength={6} onChange={(e) => setPin(e.target.value)} />
        <label>Reason for your visit
          <select value={purpose} required onChange={(e) => setPurpose(e.target.value)}>
            <option value="">Select…</option>
            {types.map((t) => <option key={t.key} value={t.key}>{t.label} (₦{t.fee})</option>)}
          </select>
        </label>
        <input placeholder="Anything else? (optional)" value={note} maxLength={200}
          onChange={(e) => setNote(e.target.value)} />
        {error && <p role="alert" style={{ color: "#b91c1c" }}>{error}</p>}
        <button type="submit" disabled={busy}>{busy ? "Please wait…" : "Book my visit"}</button>
      </form>
      <p style={{ fontSize: 13 }}>Insured patients pay nothing here: the verification desk confirms your cover when you arrive. In an emergency, come straight to the hospital.</p>
    </main>
  );
}
