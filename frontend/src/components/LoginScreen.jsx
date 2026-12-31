import { useState } from "react";
import { signIn, completeNewPassword } from "../services/auth";

export default function LoginScreen() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [challengeSession, setChallengeSession] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      if (challengeSession) {
        await completeNewPassword(email.trim(), newPassword, challengeSession);
      } else {
        const result = await signIn(email.trim(), password);
        if (result.challenge) setChallengeSession(result.session);
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="app">
      <main className="page-content" style={{ maxWidth: 400, paddingTop: 64 }}>
        <p className="brand" style={{ margin: "0 0 8px" }}>PulseFlow Staff</p>
        <div className="card">
          <h1 style={{ fontSize: "1.4rem" }}>{challengeSession ? "Choose a new password" : "Staff sign in"}</h1>
          <form onSubmit={submit} className="stack">
            <label>
              Email
              <input type="email" value={email} required autoComplete="username"
                onChange={(e) => setEmail(e.target.value)} disabled={!!challengeSession} />
            </label>
            {!challengeSession ? (
              <label>
                Password
                <input type="password" value={password} required autoComplete="current-password"
                  onChange={(e) => setPassword(e.target.value)} />
              </label>
            ) : (
              <>
                <p className="alert info" style={{ marginBottom: 0 }}>
                  First sign-in: choose a new password with 10 or more characters, upper and lower case, and a number.
                </p>
                <label>
                  New password
                  <input type="password" value={newPassword} required minLength={10} autoComplete="new-password"
                    onChange={(e) => setNewPassword(e.target.value)} />
                </label>
              </>
            )}
            {error && <p role="alert" className="alert" style={{ marginBottom: 0 }}>{error}</p>}
            <button type="submit" disabled={busy}>
              {busy ? "Please wait…" : challengeSession ? "Set password" : "Sign in"}
            </button>
          </form>
        </div>
        <p className="muted">Patients: go to the home page of this site instead.</p>
      </main>
    </div>
  );
}
