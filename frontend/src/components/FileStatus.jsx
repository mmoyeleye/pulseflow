import { useState } from "react";
import { lookupFile, setPin } from "../services/api";

export default function FileStatus() {
  const [ref, setRef] = useState("");
  const [dob, setDob] = useState("");
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [pin, setPinValue] = useState("");
  const [pinMessage, setPinMessage] = useState("");
  const [pinError, setPinError] = useState("");

  async function savePin(e) {
    e.preventDefault();
    setPinError("");
    setPinMessage("");
    try {
      await setPin(ref.trim().toUpperCase(), dob, pin);
      setPinMessage("PIN saved. You can now book visits from your phone.");
      setPinValue("");
    } catch (err) {
      setPinError(err.message);
    }
  }

  async function submit(e) {
    e.preventDefault();
    setError("");
    setResult(null);
    setBusy(true);
    try {
      setResult(await lookupFile(ref.trim().toUpperCase(), dob));
    } catch (err) {
      setError(err.status === 404 ? "We could not find a match. Check the reference and date of birth." : err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="page-content" style={{ maxWidth: 420, margin: "0 auto" }}>
      <h2>My file</h2>
      <p>Enter the registration reference you were given and your date of birth.</p>
      <form onSubmit={submit} style={{ display: "grid", gap: 12 }}>
        <input placeholder="Registration reference (REG-XXXXXX)" value={ref} required
          onChange={(e) => setRef(e.target.value)} />
        <label>Date of birth
          <input type="date" value={dob} required onChange={(e) => setDob(e.target.value)} />
        </label>
        <button type="submit" disabled={busy}>{busy ? "Checking…" : "Check my file"}</button>
      </form>
      {error && <p role="alert" style={{ color: "#b91c1c" }}>{error}</p>}
      {result && result.fileStatus === "PENDING_PAYMENT" && (
        <p>Your file is waiting for the file-opening fee (₦{result.feeDue}). Please go to the cashier with your reference.</p>
      )}
      {result && result.fileStatus === "ACTIVE" && (
        <section>
          <p>Your file is open. Your permanent card number:</p>
          <p style={{ fontSize: 28, fontWeight: "bold", letterSpacing: 2 }}>{result.cardNumber}</p>
          <p>Use it each time you visit, and in "Check my place" to follow the queue.</p>

          <h3>PIN for booking visits online</h3>
          <p>After reception has confirmed your identity in person, set a 4 to 6 digit PIN here. You will use your card number and PIN to book visits.</p>
          <form onSubmit={savePin} style={{ display: "grid", gap: 8 }}>
            <input type="password" inputMode="numeric" placeholder="Choose a PIN" value={pin} required
              minLength={4} maxLength={6} onChange={(e) => setPinValue(e.target.value)} />
            <button type="submit">Save PIN</button>
          </form>
          {pinMessage && <p>{pinMessage}</p>}
          {pinError && <p role="alert" style={{ color: "#b91c1c" }}>{pinError}</p>}
        </section>
      )}
    </main>
  );
}
