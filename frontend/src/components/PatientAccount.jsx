import { useEffect, useState } from "react";
import {
  confirmPatientSignUp,
  signInPatient,
  signOutPatient,
  signUpPatient,
} from "../services/auth";
import { getMyPatientProfile, getMyPatientHistory } from "../services/api";

export default function PatientAccount({ session }) {
  const [mode, setMode] = useState("signin");
  const [name, setName] = useState("");
  const [email, setEmail] = useState(session?.email || "");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [needsConfirmation, setNeedsConfirmation] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [profile, setProfile] = useState(null);
  const [history, setHistory] = useState(null);

  useEffect(() => {
    if (!session) return;
    Promise.all([getMyPatientProfile(), getMyPatientHistory()])
      .then(([profileData, historyData]) => {
        setProfile(profileData.profile);
        setHistory(historyData);
      })
      .catch((err) => setError(err.message));
  }, [session]);

  async function submit(e) {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      if (needsConfirmation) {
        await confirmPatientSignUp(email, code);
        setNeedsConfirmation(false);
        setMode("signin");
        setPassword("");
      } else if (mode === "signup") {
        await signUpPatient(email, password, name);
        setNeedsConfirmation(true);
      } else {
        await signInPatient(email, password);
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  if (session) {
    return (
      <main className="page-content" style={{ maxWidth: 760, margin: "0 auto" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <h1>My patient account</h1>
          <button type="button" onClick={signOutPatient}>Sign out</button>
        </div>
        {error && <p role="alert" style={{ color: "#b91c1c" }}>{error}</p>}
        {!profile && !error && <p>Loading profile…</p>}
        {profile && (
          <>
            <section>
              <h2>Profile</h2>
              <dl style={{ display: "grid", gridTemplateColumns: "max-content 1fr", gap: "8px 16px" }}>
                <dt>Name</dt><dd style={{ margin: 0 }}>{profile.name}</dd>
                <dt>Email</dt><dd style={{ margin: 0 }}>{profile.email}</dd>
                <dt>Date of birth</dt><dd style={{ margin: 0 }}>{profile.dob}</dd>
                <dt>Card number</dt><dd style={{ margin: 0 }}>{profile.cardNumber || "Issued after payment"}</dd>
                <dt>File status</dt><dd style={{ margin: 0 }}>{profile.fileStatus}</dd>
              </dl>
            </section>
            <section style={{ marginTop: 28 }}>
              <h2>My history</h2>
              {history?.visits?.length === 0 && history?.audit?.length === 0 && <p>No visit or account history yet.</p>}
              {history?.visits?.map((visit) => (
                <article key={`${visit.patientId}-${visit.createdAt}`} style={{ borderBottom: "1px solid #ddd", padding: "10px 0" }}>
                  <strong>{visit.createdAt ? new Date(visit.createdAt).toLocaleString() : "Visit"}</strong>
                  <div>Queue #{visit.queueNumber || "—"} · {visit.status || "—"} · {visit.currentStage || "—"}</div>
                </article>
              ))}
              {history?.audit?.map((item) => (
                <article key={item.id} style={{ borderBottom: "1px solid #ddd", padding: "10px 0" }}>
                  <strong>{item.action.replace(/_/g, " ")}</strong>
                  {item.at && <div>{new Date(item.at).toLocaleString()}</div>}
                </article>
              ))}
            </section>
          </>
        )}
      </main>
    );
  }

  return (
    <main className="page-content" style={{ maxWidth: 420, margin: "0 auto" }}>
      <h1>Patient account</h1>
      <div style={{ display: "flex", gap: 8 }}>
        <button type="button" onClick={() => setMode("signin")} disabled={mode === "signin"}>Sign in</button>
        <button type="button" onClick={() => setMode("signup")} disabled={mode === "signup"}>Create account</button>
      </div>
      <form onSubmit={submit} style={{ display: "grid", gap: 12, marginTop: 16 }}>
        {mode === "signup" && (
          <input placeholder="Full name" value={name} onChange={(e) => setName(e.target.value)} required />
        )}
        <input type="email" placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} required />
        {!needsConfirmation ? (
          <input type="password" placeholder="Password" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={10} />
        ) : (
          <input placeholder="Email verification code" value={code} onChange={(e) => setCode(e.target.value)} required />
        )}
        {error && <p role="alert" style={{ color: "#b91c1c" }}>{error}</p>}
        <button type="submit" disabled={busy}>
          {busy ? "Please wait…" : needsConfirmation ? "Verify email" : mode === "signup" ? "Create account" : "Sign in"}
        </button>
      </form>
    </main>
  );
}
