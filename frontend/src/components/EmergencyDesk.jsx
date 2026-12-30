import { useEffect, useState } from "react";
import { emergencyRegister, emergencyOpen, emergencyLink } from "../services/api";

const when = (iso) =>
  new Date(iso).toLocaleString("en-NG", { timeZone: "Africa/Lagos", dateStyle: "medium", timeStyle: "short" });

// Emergency desk. Register a patient with no file straight into the queue, then link the visit
// to a real patient file once the patient is stable or a relative arrives.
export default function EmergencyDesk({ canRegister = true, canLink = true }) {
  const [form, setForm] = useState({ description: "", name: "", phone: "", sex: "", approxAge: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(null);
  const [open, setOpen] = useState(null);
  const [loadError, setLoadError] = useState("");
  const [linking, setLinking] = useState(null); // visitRef being linked
  const [lookup, setLookup] = useState("");
  const [linkError, setLinkError] = useState("");
  const [linkMsg, setLinkMsg] = useState("");

  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  async function loadOpen() {
    setLoadError("");
    try {
      setOpen((await emergencyOpen()).items);
    } catch (err) {
      setLoadError(err.message);
    }
  }
  useEffect(() => { loadOpen(); }, []);

  async function register(e) {
    e.preventDefault();
    setError("");
    setDone(null);
    setBusy(true);
    try {
      const payload = {
        description: form.description,
        name: form.name || undefined,
        phone: form.phone || undefined,
        sex: form.sex || undefined,
        approxAge: form.approxAge ? Number(form.approxAge) : undefined,
      };
      const res = await emergencyRegister(payload);
      setDone(res);
      setForm({ description: "", name: "", phone: "", sex: "", approxAge: "" });
      loadOpen();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function link(e) {
    e.preventDefault();
    setLinkError("");
    setLinkMsg("");
    const v = lookup.trim();
    const payload = /^REG-/i.test(v) ? { registrationRef: v } : { cardNumber: v };
    try {
      const res = await emergencyLink(linking, payload);
      setLinkMsg(res.message);
      setLinking(null);
      setLookup("");
      loadOpen();
    } catch (err) {
      setLinkError(err.message);
    }
  }

  return (
    <section className="stack">
      <div>
        <h2 style={{ marginBottom: 4 }}>Emergency desk</h2>
        <p className="muted" style={{ margin: 0 }}>
          For a patient who needs care now and has no file. They go straight into the queue with no payment, ahead of routine patients.
        </p>
      </div>

      {canRegister && (
        <form onSubmit={register} className="card stack">
          <h3 style={{ margin: 0 }}>Register an emergency patient</h3>
          <label>
            Describe the patient so staff can recognise them
            <input value={form.description} onChange={set("description")} required maxLength={200}
              placeholder="e.g. Unknown man, about 40, road accident, blue shirt" />
          </label>
          <div className="grid grid-2">
            <label>Name, if known<input value={form.name} onChange={set("name")} /></label>
            <label>Phone of a relative, if known<input type="tel" value={form.phone} onChange={set("phone")} /></label>
            <label>Sex
              <select value={form.sex} onChange={set("sex")}>
                <option value="">Not known</option>
                <option value="MALE">Male</option>
                <option value="FEMALE">Female</option>
                <option value="OTHER">Other</option>
              </select>
            </label>
            <label>Approximate age<input type="number" min={0} max={120} value={form.approxAge} onChange={set("approxAge")} /></label>
          </div>
          {error && <p role="alert" className="alert">{error}</p>}
          <button type="submit" className="btn-danger" disabled={busy}>{busy ? "Registering…" : "Register emergency patient"}</button>
        </form>
      )}

      {done && (
        <div className="alert ok" role="status">
          <strong>Registered.</strong> Queue number <strong>{done.queueNumber}</strong>, visit reference <strong>{done.visitRef}</strong>.
          Write the reference on the patient's wristband or folder.
        </div>
      )}
      {linkMsg && <div className="alert ok" role="status">{linkMsg}</div>}

      <div className="card">
        <div className="row-between">
          <h3 style={{ margin: 0 }}>Emergency visits waiting for a patient file</h3>
          <button type="button" onClick={loadOpen}>Refresh</button>
        </div>
        {loadError && <p role="alert" className="alert" style={{ marginTop: 10 }}>{loadError}</p>}
        {open && open.length === 0 && <p className="muted" style={{ marginTop: 10 }}>None. Every emergency visit is linked to a file.</p>}
        {open && open.map((o) => (
          <div key={o.visitRef} style={{ borderTop: "1px solid var(--line)", padding: "12px 0" }}>
            <div className="row-between">
              <div>
                <strong>{o.name}</strong> <span className="badge bad">Queue {o.queueNumber}</span>
                <div className="muted">{o.description}</div>
                <div className="muted">{o.visitRef} · {when(o.createdAt)}</div>
              </div>
              {canLink && linking !== o.visitRef && (
                <button type="button" onClick={() => { setLinking(o.visitRef); setLinkError(""); setLinkMsg(""); }}>Link to a file</button>
              )}
            </div>
            {canLink && linking === o.visitRef && (
              <form onSubmit={link} className="row" style={{ marginTop: 10 }}>
                <input style={{ maxWidth: 280 }} autoFocus required value={lookup} onChange={(e) => setLookup(e.target.value)}
                  placeholder="Card number or REG- reference" />
                <button type="submit" className="btn-primary">Link visit</button>
                <button type="button" onClick={() => setLinking(null)}>Cancel</button>
                {linkError && <p role="alert" className="alert" style={{ width: "100%", margin: 0 }}>{linkError}</p>}
              </form>
            )}
          </div>
        ))}
        {canLink && <p className="muted" style={{ marginBottom: 0 }}>
          To link a visit, first open the patient's file under New patient (or find their existing card number), then enter the card number or registration reference here.
        </p>}
      </div>
    </section>
  );
}
