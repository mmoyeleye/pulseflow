import { useState } from "react";
import { getSession } from "../services/auth";
import { visitGet, visitPay, visitCoverage, visitWaiver } from "../services/api";

const naira = (n) => "₦" + Number(n).toLocaleString("en-NG");

export default function VisitPayments() {
  const session = getSession();
  const isSupervisor = Boolean(session && session.groups.includes("SUPERVISOR"));

  const [key, setKey] = useState("");
  const [visit, setVisit] = useState(null);
  const [method, setMethod] = useState("CASH");
  const [reference, setReference] = useState("");
  const [note, setNote] = useState("");
  const [selfPay, setSelfPay] = useState(false);
  const [done, setDone] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  function reset() {
    setKey("");
    setVisit(null);
    setMethod("CASH");
    setReference("");
    setNote("");
    setSelfPay(false);
    setDone(null);
    setError("");
  }

  async function run(fn, label) {
    setError("");
    setBusy(true);
    try {
      const r = await fn();
      setDone({ label, ...r });
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function find(e) {
    e.preventDefault();
    setError("");
    setVisit(null);
    setSelfPay(false);
    setBusy(true);
    try {
      setVisit(await visitGet(key.trim().toUpperCase()));
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    return (
      <section style={{ maxWidth: 460 }}>
        <h2>{done.label}</h2>
        <p>{done.name} · queue number {done.queueNumber}</p>
        {done.receiptNo && <p>Receipt {done.receiptNo}: {naira(done.amount)} by {done.method}</p>}
        <p>The patient can now be called when their turn comes.</p>
        {done.receiptNo && <button onClick={() => window.print()}>Print</button>}{" "}
        <button onClick={reset}>Next patient</button>
      </section>
    );
  }

  const awaitingCoverage = visit && visit.paymentStatus === "PENDING_COVERAGE";
  const awaitingPayment = visit && visit.paymentStatus === "PENDING_PAYMENT";
  const showPayForm = awaitingPayment || (awaitingCoverage && selfPay);

  return (
    <section style={{ maxWidth: 520 }}>
      <h2>Visit payments</h2>
      <form onSubmit={find} style={{ display: "flex", gap: 8 }}>
        <input placeholder="Visit reference (VIS-XXXXXX) or card number" value={key} required
          onChange={(e) => setKey(e.target.value)} />
        <button type="submit" disabled={busy}>Find visit</button>
      </form>
      {error && <p role="alert" style={{ color: "#b91c1c" }}>{error}</p>}

      {visit && (
        <article style={{ border: "1px solid #ccc", padding: 12, margin: "12px 0" }}>
          <h3>{visit.displayName}</h3>
          <p>Queue number {visit.queueNumber} · {visit.purposeLabel} · {visit.patientType}</p>

          {!awaitingPayment && !awaitingCoverage ? (
            <p>Nothing to collect. Payment status: <strong>{visit.paymentStatus}</strong></p>
          ) : (
            <>
              {awaitingCoverage && (
                <form onSubmit={(e) => { e.preventDefault(); run(() => visitCoverage(visit.visitRef, note), "Coverage confirmed"); }}
                  style={{ display: "grid", gap: 8 }}>
                  <div role="alert" style={{ background: "#fef3c7", border: "1px solid #d97706", padding: 10 }}>
                    <strong>{visit.patientType} patient.</strong> Confirm their cover and enter the membership or
                    authorisation number. Do not take payment unless they are paying themselves.
                  </div>
                  <input placeholder="Membership or authorisation number" value={note} required minLength={3}
                    onChange={(e) => setNote(e.target.value)} />
                  <button type="submit" disabled={busy}>Confirm insurance coverage</button>
                </form>
              )}

              <p>Visit fee: <strong>{naira(visit.feeDue)}</strong></p>
              {awaitingCoverage && (
                <label>
                  <input type="checkbox" checked={selfPay} onChange={(e) => setSelfPay(e.target.checked)} />{" "}
                  Coverage is not available, the patient is paying themselves
                </label>
              )}
              {showPayForm && (
                <form onSubmit={(e) => { e.preventDefault(); run(() => visitPay(visit.visitRef, visit.feeDue, method, reference, selfPay), "Payment recorded"); }}
                  style={{ display: "grid", gap: 8, marginTop: 8 }}>
                  <select value={method} onChange={(e) => setMethod(e.target.value)}>
                    <option value="CASH">Cash</option>
                    <option value="POS">POS</option>
                    <option value="TRANSFER">Bank transfer</option>
                  </select>
                  {method !== "CASH" && (
                    <input placeholder="POS or transfer reference" value={reference} required
                      onChange={(e) => setReference(e.target.value)} />
                  )}
                  <button type="submit" disabled={busy}>Record {naira(visit.feeDue)} payment</button>
                </form>
              )}

              {isSupervisor && (
                <form onSubmit={(e) => { e.preventDefault(); run(() => visitWaiver(visit.visitRef, note), "Fee waived"); }}
                  style={{ display: "grid", gap: 8, marginTop: 12 }}>
                  <strong>Waive the fee (supervisor)</strong>
                  <input placeholder="Reason for the waiver" value={note} required minLength={5}
                    onChange={(e) => setNote(e.target.value)} />
                  <button type="submit" disabled={busy}>Waive</button>
                </form>
              )}
            </>
          )}
        </article>
      )}
    </section>
  );
}
