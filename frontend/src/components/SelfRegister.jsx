import { useState } from "react";
import { registerSelf } from "../services/api";

export default function SelfRegister() {
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      setResult(await registerSelf(name, phone));
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  if (result) {
    return (
      <main className="page-content" style={{ maxWidth: 420, margin: "0 auto" }}>
        <h2>Your file is open, {result.name}</h2>
        <p>Your card number:</p>
        <p style={{ fontSize: 28, fontWeight: "bold", letterSpacing: 2 }}>{result.cardNumber}</p>
        <p>
          This number is permanent. Save or screenshot it. Every time you visit, tell
          reception your card number and the reason for your visit, and they will add you
          to the queue. You can then use the card number here to check your place.
        </p>
      </main>
    );
  }

  return (
    <main className="page-content" style={{ maxWidth: 420, margin: "0 auto" }}>
      <h2>Open your patient file</h2>
      <p>Do this once. You will get a permanent card number.</p>
      <form onSubmit={submit} style={{ display: "grid", gap: 12 }}>
        <input placeholder="Full name" value={name} required onChange={(e) => setName(e.target.value)} />
        <input type="tel" placeholder="Phone number" value={phone} required onChange={(e) => setPhone(e.target.value)} />
        <button type="submit" disabled={busy}>{busy ? "Please wait…" : "Get my card number"}</button>
      </form>
      {error && <p role="alert" style={{ color: "#b91c1c" }}>{error}</p>}
    </main>
  );
}
