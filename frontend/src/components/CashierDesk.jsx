import { useEffect, useState } from "react";
import { getSession } from "../services/auth";
import {
  cashierGetFile,
  cashierPay,
  cashierExempt,
  cashierPayments,
  cashierVoid,
} from "../services/api";

const naira = (n) => "₦" + Number(n).toLocaleString("en-NG");
const INSURED = ["HMO", "NHIA", "CORPORATE"];

export default function CashierDesk() {
  const session = getSession();
  const isSupervisor = Boolean(session && session.groups.includes("SUPERVISOR"));

  const [ref, setRef] = useState("");
  const [file, setFile] = useState(null);
  const [method, setMethod] = useState("CASH");
  const [reference, setReference] = useState("");
  const [reason, setReason] = useState("INSURANCE_COVERED");
  const [note, setNote] = useState("");
  const [selfPay, setSelfPay] = useState(false);
  const [done, setDone] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [today, setToday] = useState(null);
  const [voidTarget, setVoidTarget] = useState(null);
  const [voidReason, setVoidReason] = useState("");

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
    setSelfPay(false);
    setDone(null);
    setError("");
    loadToday();
  }

  async function find(e) {
    e.preventDefault();
    setError("");
    setFile(null);
    setSelfPay(false);
    setBusy(true);
    try {
      const f = await cashierGetFile(ref.trim().toUpperCase());
      setFile(f);
      if (!INSURED.includes(f.category)) setReason("WAIVER");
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
      const r = await cashierPay(file.registrationRef, file.feeDue, method, reference, selfPay);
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

  async function doVoid(e) {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      await cashierVoid(voidTarget, voidReason);
      setVoidTarget(null);
      setVoidReason("");
      await loadToday();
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

  const insured = file && INSURED.includes(file.category);
  const showPayForm = file && file.fileStatus === "PENDING_PAYMENT" && (!insured || selfPay);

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
          <p>Age {file.age} · {file.sex} · Category: <strong>{file.category}</strong></p>

          {file.fileStatus !== "PENDING_PAYMENT" ? (
            <p>This file is already active. Card number: <strong>{file.cardNumber}</strong></p>
          ) : (
            <>
              {insured && (
                <div role="alert" style={{ background: "#fef3c7", border: "1px solid #d97706", padding: 10, marginBottom: 10 }}>
                  <strong>This patient is registered as {file.category}.</strong> They are normally covered, so
                  do not take payment unless they choose to pay themselves. Use "Activate without payment" below
                  and enter the membership number.
                </div>
              )}

              <form onSubmit={exempt} style={{ display: "grid", gap: 8 }}>
                <strong>No payment needed</strong>
                <select value={reason} onChange={(e) => setReason(e.target.value)}>
                  {insured && <option value="INSURANCE_COVERED">Covered by insurance (HMO, NHIA, corporate)</option>}
                  <option value="WAIVER">Waiver (supervisor only)</option>
                </select>
                <input placeholder={reason === "WAIVER" ? "Reason for the waiver" : "Membership or policy number"}
                  value={note} required minLength={3} maxLength={200} onChange={(e) => setNote(e.target.value)} />
                <button type="submit" disabled={busy}>Activate without payment</button>
              </form>

              <hr />
              <p>File-opening fee: <strong>{naira(file.feeDue)}</strong></p>
              {insured && (
                <label>
                  <input type="checkbox" checked={selfPay} onChange={(e) => setSelfPay(e.target.checked)} />{" "}
                  The patient chose to pay themselves instead of using insurance
                </label>
              )}
              {showPayForm && (
                <form onSubmit={pay} style={{ display: "grid", gap: 8, marginTop: 8 }}>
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
              )}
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
            {today.totals.voidedCount > 0 && ` · ${today.totals.voidedCount} voided`}
          </p>
          <ul>
            {today.items.map((i) => {
              const voided = (i.status || "PAID") === "VOIDED";
              return (
                <li key={i.receiptNo} style={voided ? { textDecoration: "line-through", color: "#6b7280" } : undefined}>
                  {i.receiptNo} · {i.patientName} · {naira(i.amount)} · {i.method}
                  {voided && <em style={{ textDecoration: "none" }}> (voided: {i.voidReason})</em>}
                  {isSupervisor && !voided && (
                    <> <button onClick={() => { setVoidTarget(i.receiptNo); setVoidReason(""); }}>Void</button></>
                  )}
                </li>
              );
            })}
          </ul>
          {voidTarget && (
            <form onSubmit={doVoid} style={{ display: "grid", gap: 8, border: "1px solid #b91c1c", padding: 10 }}>
              <strong>Void {voidTarget}</strong>
              <p>The card stays active and the fee is marked voided. Refund the patient if money was taken.</p>
              <input placeholder="Reason for voiding" value={voidReason} required minLength={5} maxLength={200}
                onChange={(e) => setVoidReason(e.target.value)} />
              <div>
                <button type="submit" disabled={busy}>Confirm void</button>{" "}
                <button type="button" onClick={() => setVoidTarget(null)}>Cancel</button>
              </div>
            </form>
          )}
        </section>
      )}
    </section>
  );
}
