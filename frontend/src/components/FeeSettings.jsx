import { useEffect, useState } from "react";
import { getStaffFees, saveFees } from "../services/api";

// Supervisor only. Changing a fee affects new visits only; visits already booked keep the fee they were given.
export default function FeeSettings() {
  const [rows, setRows] = useState(null);
  const [values, setValues] = useState({});
  const [error, setError] = useState("");
  const [saved, setSaved] = useState("");
  const [busy, setBusy] = useState(false);

  async function load() {
    try {
      const d = await getStaffFees();
      setRows(d.purposes);
      setValues(Object.fromEntries(d.purposes.map((p) => [p.key, String(p.fee)])));
    } catch (err) {
      setError(err.message);
    }
  }
  useEffect(() => { load(); }, []);

  async function save(e) {
    e.preventDefault();
    setError("");
    setSaved("");
    const fees = {};
    for (const p of rows) {
      const n = Number(values[p.key]);
      if (!Number.isInteger(n) || n < 0) {
        setError(`${p.label}: enter a whole number of naira`);
        return;
      }
      fees[p.key] = n;
    }
    setBusy(true);
    try {
      const res = await saveFees(fees);
      setSaved(res.unchanged ? "No changes to save." : "Fees saved. New visits will use them.");
      load();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="stack" style={{ maxWidth: 520 }}>
      <div>
        <h2 style={{ marginBottom: 4 }}>Visit fees</h2>
        <p className="muted" style={{ margin: 0 }}>
          What a patient pays for each purpose of visit. A change applies to new visits only.
          Every change is recorded in the activity log.
        </p>
      </div>
      {rows && (
        <form onSubmit={save} className="card stack">
          {rows.map((p) => (
            <label key={p.key}>
              {p.label} (₦)
              <input type="number" min={0} step={1} value={values[p.key] ?? ""} onChange={(e) => setValues({ ...values, [p.key]: e.target.value })} />
            </label>
          ))}
          {error && <p role="alert" className="alert">{error}</p>}
          {saved && <p role="status" className="alert ok">{saved}</p>}
          <button type="submit" disabled={busy}>{busy ? "Saving…" : "Save fees"}</button>
        </form>
      )}
      {!rows && error && <p role="alert" className="alert">{error}</p>}
      <p className="muted">The file-opening fee is set separately when the system is deployed.</p>
    </section>
  );
}
