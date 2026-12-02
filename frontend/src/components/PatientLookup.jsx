import { useState } from "react";
import { lookupStatus } from "../services/api";

export default function PatientLookup() {
  const [cardNumber, setCardNumber] = useState("");
  const [phone, setPhone] = useState("");
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    setError("");
    setResult(null);
    setBusy(true);
    try {
      setResult(
        await lookupStatus(cardNumber.trim().toUpperCase(), phone.trim()),
      );
    } catch (err) {
      setError(
        err.status === 404
          ? "We could not find a match. Check your card number and phone number."
          : err.message,
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="app">
      <main
        className="page-content"
        style={{ maxWidth: 420, margin: "0 auto" }}
      >
        <h1>Check your place in the queue</h1>
        <form onSubmit={submit} style={{ display: "grid", gap: 12 }}>
          <input
            placeholder="Card number (GOPD-XXXXXX)"
            value={cardNumber}
            required
            onChange={(e) => setCardNumber(e.target.value)}
          />
          <input
            type="tel"
            placeholder="Phone number"
            value={phone}
            required
            onChange={(e) => setPhone(e.target.value)}
          />
          <button type="submit" disabled={busy}>
            {busy ? "Checking…" : "Check status"}
          </button>
        </form>
        {error && (
          <p role="alert" style={{ color: "#b91c1c" }}>
            {error}
          </p>
        )}
        {result && (
          <section style={{ marginTop: 16 }}>
            <h2>{result.name}</h2>
            {result.status === "NOT_CHECKED_IN" ? (
              <p>You have not been checked in today. Please see reception.</p>
            ) : (
              <>
                <p>
                  Queue number: <strong>{result.queueNumber}</strong>
                </p>
                <p>Status: {result.status}</p>
                {result.position != null && (
                  <p>People ahead of you: {result.position - 1}</p>
                )}
                {result.estimatedWaitMinutes != null && (
                  <p>Estimated wait: about {result.estimatedWaitMinutes} min</p>
                )}
              </>
            )}
          </section>
        )}
      </main>
    </div>
  );
}
