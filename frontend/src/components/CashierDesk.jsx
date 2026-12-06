import { useEffect, useState } from "react";
import { cashierGetFile, cashierPay, cashierExempt, cashierPayments } from "../services/api";

const naira = (n) => "₦" + Number(n).toLocaleString("en-NG");

export default function CashierDesk() {
  const [ref, setRef] = useState("");
  const [file, setFile] = useState(null);
  const [method, setMethod] = useState("CASH");
  const [reference, setReference] = useState("");
  const [reason, setReason] = useState("INSURANCE_COVERED");
  const [note, setNote] = useState("");
  const [done, setDone] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [today, setToday] = useState(null);

  async function loadToday() {
    try {
      setToday(await cashierPayments());
    } catch (err) {
      /* the summary is secondary; ignore */
    }
  }

  useEffect(() => {
    loadToday();
  }, []);

  function reset() {
    setRef("");
    setFile(null);
    setMethod("CASH");
    setReference("");
    setReason("INSURANCE_COVERED");
    setNote("");
    setDone(null);
    setError("");
    loadToday();
  }

  async function find(e) {
    e.preventDefault();
    setError("");
    setFile(null);
    setBusy(true);
    try {
      setFile(await cashierGetFile(ref.trim().toUpperCase()));
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function pay(e) {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      const r = await cashierPay(file.registrationRef, file.feeDue, method, reference);
      setDone({ type: "PAID", ...r });
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function exempt(e) {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      const r = await cashierExempt(file.registrationRef, reason, note);
      setDone({ type: "EXEMPT", ...r });
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    return (
      <section style={{ maxWidth: 460 }}>
        <h2>{done.type === "PAID" ? "Payment recorded" : "File activated"}</h2>
        <p>{done.name}</p>
        {done.type === "PAID" && (
          <p>Receipt {done.receiptNo}: {naira(done.amount)} by {done.method}</p>
        )}
        {done.type === "EXEMPT" && <p>Fee not charged ({done.reason === "WAIVER" ? "waiver" : "covered by insurance"}).</p>}
        <p>Card number:</p>
        <p style={{ fontSize: 28, fontWeight: "bold", letterSpacing: 2 }}>{done.cardNumber}</p>
        <button onClick={() => window.print()}>Print</button>{" "}
        <button onClick={reset}>Next patient</button>
      </section>
    );
  }

  return (
    <section style={{ maxWidth: 520 }}>
      <h2>Cashier</h2>
      <form onSubmit={find} style={{ display: "flex", gap: 8 }}>
        <input placeholder="Registration reference (REG-XXXXXX)" value={ref} required
          onChange={(e) => setRef(e.target.value)} />
        <button type="submit" disabled={busy}>Find file</button>
      </form>
      {error && <p role="alert" style={{ color: "#b91c1c" }}>{error}</p>}

      {file && (
        <article style={{ border: "1px solid #ccc", padding: 12, margin: "12px 0" }}>
          <h3>{file.displayName}</h3>
          <p>Age {file.age} · {file.sex} · Category: {file.category}</p>
          {file.fileStatus !== "PENDING_PAYMENT" ? (
            <p>This file is already active. Card number: <strong>{file.cardNumber}</strong></p>
          ) : (
            <>
              <p>File-opening fee: <strong>{naira(file.feeDue)}</strong></p>

              <form onSubmit={pay} style={{ display: "grid", gap: 8 }}>
                <label>Payment method
                  <select value={method} onChange={(e) => setMethod(e.target.value)}>
                    <option value="CASH">Cash</option>
                    <option value="POS">POS</option>
                    <option value="TRANSFER">Bank transfer</option>
                  </select>
                </label>
                {method !== "CASH" && (
                  <input placeholder="POS or transfer reference" value={reference} required
                    onChange={(e) => setReference(e.target.value)} />
                )}
                <button type="submit" disabled={busy}>Record {naira(file.feeDue)} payment</button>
              </form>

              <hr />
              <form onSubmit={exempt} style={{ display: "grid", gap: 8 }}>
                <strong>No payment needed</strong>
                <select value={reason} onChange={(e) => setReason(e.target.value)}>
                  <option value="INSURANCE_COVERED">Covered by insurance (HMO, NHIA, corporate)</option>
                  <option value="WAIVER">Waiver (supervisor only)</option>
                </select>
                <input placeholder={reason === "WAIVER" ? "Reason for the waiver" : "Membership or policy number"}
                  value={note} required minLength={3} maxLength={200} onChange={(e) => setNote(e.target.value)} />
                <button type="submit" disabled={busy}>Activate without payment</button>
              </form>
            </>
          )}
        </article>
      )}

      {today && (
        <section style={{ marginTop: 24 }}>
          <h3>Today's payments ({today.date})</h3>
          <p>
            {today.totals.count} payments · total <strong>{naira(today.totals.total)}</strong>
            {Object.entries(today.totals.byMethod).map(([m, v]) => ` · ${m} ${naira(v)}`)}
          </p>
          <ul>
            {today.items.map((i) => (
              <li key={i.receiptNo}>{i.receiptNo} · {i.patientName} · {naira(i.amount)} · {i.method}</li>
            ))}
          </ul>
        </section>
      )}
    </section>
  );
}
