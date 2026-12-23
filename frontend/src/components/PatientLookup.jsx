import { useState } from "react";
import { lookupStatus } from "../services/api";

export default function PatientLookup() {
  const [cardNumber, setCardNumber] = useState("");
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    setError("");
    setResult(null);
    setBusy(true);
    try {
      setResult(await lookupStatus(cardNumber.trim().toUpperCase()));
    } catch (err) {
      setError(
        err.status === 404
          ? "We could not find a match. Check your card number."
          : err.message,
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="page-content" style={{ maxWidth: 420, margin: "0 auto" }}>
      <h1>Check your place in the queue</h1>
      <form onSubmit={submit} style={{ display: "grid", gap: 12 }}>
        <input
          placeholder="Card number (GOPD-XXXXXX)"
          value={cardNumber}
          required
          onChange={(e) => setCardNumber(e.target.value)}
        />
        <button type="submit" disabled={busy}>{busy ? "Checking…" : "Check status"}</button>
      </form>
      {error && <p role="alert" style={{ color: "#b91c1c" }}>{error}</p>}
      {result && (
        <section style={{ marginTop: 16 }}>
          {result.status === "NOT_CHECKED_IN" ? (
            <p>You are not in today's queue. Please see reception.</p>
          ) : (
            <>
              <p>Queue number: <strong>{result.queueNumber}</strong>
                {result.visitRef && <> · Visit reference: <strong>{result.visitRef}</strong></>}</p>
              {result.purpose && <p>Visit: {result.purpose}</p>}
              {result.paymentStatus === "PENDING_PAYMENT" && (
                <p><strong>Payment needed:</strong> pay ₦{result.feeDue} at the cashier before you can be called.</p>
              )}
              {result.paymentStatus === "PENDING_COVERAGE" && (
                <p><strong>Insurance check needed:</strong> go to the verification desk with your insurance card.</p>
              )}
              {(result.paymentStatus === "PAID" || result.paymentStatus === "COVERED" || result.paymentStatus === "WAIVED") && (
                <p>Payment done. You can be called when your turn comes.</p>
              )}
              <p>Status: {result.status}</p>
              {result.position != null && <p>People ahead of you: {result.position - 1}</p>}
              {result.estimatedWaitMinutes != null && (
                <p>Estimated wait: about {result.estimatedWaitMinutes} min</p>
              )}
            </>
          )}
        </section>
      )}
    </main>
  );
}
