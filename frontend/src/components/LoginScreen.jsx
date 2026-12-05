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
      <main
        className="page-content"
        style={{ maxWidth: 380, margin: "0 auto" }}
      >
        <h1>Staff sign in</h1>
        <form onSubmit={submit} style={{ display: "grid", gap: 12 }}>
          <input
            type="email"
            placeholder="Email"
            value={email}
            required
            onChange={(e) => setEmail(e.target.value)}
            disabled={!!challengeSession}
          />
          {!challengeSession ? (
            <input
              type="password"
              placeholder="Password"
              value={password}
              required
              onChange={(e) => setPassword(e.target.value)}
            />
          ) : (
            <>
              <p>
                First sign-in: choose a new password (10+ characters, upper and
                lower case, a number).
              </p>
              <input
                type="password"
                placeholder="New password"
                value={newPassword}
                required
                minLength={10}
                onChange={(e) => setNewPassword(e.target.value)}
              />
            </>
          )}
          {error && (
            <p role="alert" style={{ color: "#b91c1c" }}>
              {error}
            </p>
          )}
          <button type="submit" disabled={busy}>
            {busy
              ? "Please wait…"
              : challengeSession
                ? "Set password"
                : "Sign in"}
          </button>
        </form>
      </main>
    </div>
  );
}
