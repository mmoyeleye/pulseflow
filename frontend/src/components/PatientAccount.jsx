import { useEffect, useState } from "react";
import {
  confirmPatientSignUp,
  signInPatient,
  signOutPatient,
  signUpPatient,
} from "../services/auth";
import {
  getMyPatientProfile,
  getMyPatientHistory,
  getVisitTypes,
  lookupStatus,
  registerSelf,
  schedulePatientVisit,
} from "../services/api";
import PatientRegistrationForm from "./PatientRegistrationForm";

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
  const [profileMissing, setProfileMissing] = useState(false);
  const [loading, setLoading] = useState(false);
  const [view, setView] = useState("overview");
  const [types, setTypes] = useState([]);
  const [purpose, setPurpose] = useState("");
  const [visitReason, setVisitReason] = useState("");
  const [visitResult, setVisitResult] = useState(null);
  const [visitError, setVisitError] = useState("");
  const [visitBusy, setVisitBusy] = useState(false);
  const [queueStatus, setQueueStatus] = useState(null);
  const [queueError, setQueueError] = useState("");
  const [queueBusy, setQueueBusy] = useState(false);

  useEffect(() => {
    getVisitTypes().then((d) => setTypes(d.purposes)).catch(() => {});
  }, []);

  useEffect(() => {
    let active = true;
    if (!session) return () => { active = false; };

    async function loadDashboard() {
      setLoading(true);
      setError("");
      setProfileMissing(false);
      try {
        const profileData = await getMyPatientProfile();
        if (!active) return;
        setProfile(profileData.profile);
        try {
          const historyData = await getMyPatientHistory();
          if (active) setHistory(historyData);
        } catch (historyError) {
          if (historyError.code !== "PROFILE_NOT_FOUND") throw historyError;
          if (active) setHistory({ visits: [], audit: [] });
        }
      } catch (err) {
        if (!active) return;
        if (err.code === "PROFILE_NOT_FOUND") {
          setProfile(null);
          setHistory({ visits: [], audit: [] });
          setProfileMissing(true);
        } else {
          setError(err.message);
        }
      } finally {
        if (active) setLoading(false);
      }
    }

    loadDashboard();
    return () => { active = false; };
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

  async function scheduleVisit(e) {
    e.preventDefault();
    setVisitError("");
    setVisitResult(null);
    setVisitBusy(true);
    try {
      setVisitResult(
        await schedulePatientVisit({
          purpose,
          note: visitReason.trim(),
        }),
      );
    } catch (err) {
      setVisitError(err.message);
    } finally {
      setVisitBusy(false);
    }
  }

  async function openPayment() {
    setView("payment");
    setQueueError("");
    if (profile?.fileStatus === "ACTIVE" && profile.cardNumber) {
      try {
        setQueueStatus(await lookupStatus(profile.cardNumber));
      } catch (err) {
        setQueueError(err.message);
      }
    }
  }

  async function loadQueue() {
    setView("queue");
    setQueueError("");
    setQueueStatus(null);
    if (!profile?.cardNumber) {
      setQueueError("Your permanent card number is not available yet.");
      return;
    }

    setQueueBusy(true);
    try {
      setQueueStatus(await lookupStatus(profile.cardNumber));
    } catch (err) {
      setQueueError(err.message);
    } finally {
      setQueueBusy(false);
    }
  }

  async function completeProfile() {
    setProfileMissing(false);
    setView("overview");
    setLoading(true);
    setError("");
    try {
      const profileData = await getMyPatientProfile();
      setProfile(profileData.profile);
      setHistory(await getMyPatientHistory());
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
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
        {loading && <p>Loading your dashboard…</p>}
        {!loading && profileMissing && view === "overview" && (
          <section>
            <h2>Welcome to your patient dashboard</h2>
            <p>Complete your patient profile to get your card number and use every dashboard action.</p>
            <button type="button" onClick={() => setView("complete-profile")}>
              Complete my profile
            </button>
          </section>
        )}
        {!loading && profileMissing && view === "complete-profile" && (
          <section>
            <button type="button" onClick={() => setView("overview")}>Back to dashboard</button>
            <h2>Complete your patient profile</h2>
            <p>Your account is ready. Add your personal details to open your patient file.</p>
            <PatientRegistrationForm
              mode="self"
              defaultEmail={session.email}
              onSubmit={registerSelf}
              onDone={completeProfile}
            />
          </section>
        )}
        {profile && view === "overview" && (
          <>
            <section>
              <h2>Profile</h2>
              <dl style={{ display: "grid", gridTemplateColumns: "max-content 1fr", gap: "8px 16px" }}>
                <dt>Name</dt><dd style={{ margin: 0 }}>{profile.name}</dd>
                <dt>Email</dt><dd style={{ margin: 0 }}>{profile.email}</dd>
                <dt>Date of birth</dt><dd style={{ margin: 0 }}>{profile.dob}</dd>
                <dt>Card number</dt><dd style={{ margin: 0 }}>{profile.cardNumber || "Issued after payment"}</dd>
                <dt>File status</dt><dd style={{ margin: 0 }}>{profile.fileStatus}</dd>
                <dt>Payment status</dt><dd style={{ margin: 0 }}>{profile.feeStatus}</dd>
              </dl>
            </section>
            <section aria-labelledby="patient-actions" style={{ marginTop: 28 }}>
              <h2 id="patient-actions">What would you like to do?</h2>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 12 }}>
                <button type="button" onClick={() => setView("schedule")}>Schedule a visit</button>
                <button type="button" onClick={() => setView("history")}>View my history</button>
                <button type="button" onClick={loadQueue}>View my queue position</button>
                <button type="button" onClick={() => setView("file")}>View my file</button>
                <button type="button" onClick={openPayment}>Payments</button>
              </div>
            </section>
          </>
        )}
        {profile && view === "file" && (
          <section>
            <button type="button" onClick={() => setView("overview")}>Back to dashboard</button>
            <h2>My patient file</h2>
            <dl style={{ display: "grid", gridTemplateColumns: "max-content 1fr", gap: "8px 16px" }}>
              <dt>Name</dt><dd style={{ margin: 0 }}>{profile.name}</dd>
              <dt>Card number</dt><dd style={{ margin: 0 }}>{profile.cardNumber || "Issued after payment"}</dd>
              <dt>Registration reference</dt><dd style={{ margin: 0 }}>{profile.registrationRef}</dd>
              <dt>File status</dt><dd style={{ margin: 0 }}>{profile.fileStatus}</dd>
              <dt>Coverage</dt><dd style={{ margin: 0 }}>{profile.category}</dd>
              <dt>Phone</dt><dd style={{ margin: 0 }}>{profile.phone || "Not provided"}</dd>
              <dt>Address</dt><dd style={{ margin: 0 }}>{profile.address || "Not provided"}</dd>
            </dl>
          </section>
        )}
        {profile && view === "payment" && (
          <section>
            <button type="button" onClick={() => setView("overview")}>Back to dashboard</button>
            <h2>Make a payment</h2>
            {profile.fileStatus === "PENDING_PAYMENT" ? (
              <>
                <p>File-opening fee: <strong>₦{profile.feeDue}</strong></p>
                <p>Registration reference: <strong>{profile.registrationRef}</strong></p>
                <p>
                  Take this reference to the hospital cashier. The cashier will record your
                  payment and issue your permanent card number.
                </p>
              </>
            ) : (
              <>
                <p>Your file is active and there is no file-opening payment due.</p>
                <p>File fee status: <strong>{profile.feeStatus}</strong></p>
                {queueError && <p role="alert" style={{ color: "#b91c1c" }}>{queueError}</p>}
                {queueStatus && queueStatus.visitRef && (
                  <div style={{ marginTop: 12 }}>
                    <h3>Today's visit ({queueStatus.purpose || "visit"})</h3>
                    <p>Visit reference: <strong>{queueStatus.visitRef}</strong></p>
                    {queueStatus.paymentStatus === "PENDING_PAYMENT" && (
                      <p>
                        Fee: <strong>₦{queueStatus.feeDue}</strong>. Pay at the hospital cashier and show
                        this reference. You can only be called after payment is recorded.
                      </p>
                    )}
                    {queueStatus.paymentStatus === "PENDING_COVERAGE" && (
                      <p>The verification desk will confirm your insurance cover when you arrive.</p>
                    )}
                    {["PAID", "COVERED", "WAIVED", "NOT_REQUIRED"].includes(queueStatus.paymentStatus) && (
                      <p>Payment status: <strong>{queueStatus.paymentStatus}</strong>. You are cleared to be called.</p>
                    )}
                  </div>
                )}
                {queueStatus && queueStatus.status === "NOT_CHECKED_IN" && (
                  <p>You have no visit today, so there is nothing to pay.</p>
                )}
              </>
            )}
          </section>
        )}
        {profile && view === "schedule" && (
          <section>
            <button type="button" onClick={() => setView("overview")}>Back to dashboard</button>
            <h2>Schedule a visit</h2>
            <p>Register your visit for today and join the GOPD queue.</p>
            {visitResult ? (
              <div role="status" style={{ marginTop: 16 }}>
                <p><strong>Visit registered.</strong></p>
                <p>Visit reference: <strong style={{ fontSize: 22, letterSpacing: 1 }}>{visitResult.visitRef}</strong></p>
                <p>Queue number: <strong>{visitResult.queueNumber}</strong> · {visitResult.purposeLabel}</p>
                {visitResult.paymentStatus === "PENDING_PAYMENT" && <p>Fee: <strong>₦{visitResult.feeDue}</strong></p>}
                {visitResult.estimatedWaitMinutes && (
                  <p>
                    People ahead of you: {visitResult.peopleAhead}. Estimated wait: about{" "}
                    {visitResult.estimatedWaitMinutes.low} to {visitResult.estimatedWaitMinutes.high} minutes
                    once you are cleared.
                  </p>
                )}
                <p>{visitResult.instructions}</p>
                <button type="button" onClick={loadQueue}>View my queue position</button>
              </div>
            ) : (
              <form onSubmit={scheduleVisit} style={{ display: "grid", gap: 12, marginTop: 16 }}>
                <label>
                  Purpose of visit
                  <select value={purpose} required onChange={(e) => setPurpose(e.target.value)}>
                    <option value="">Select…</option>
                    {types.map((t) => <option key={t.key} value={t.key}>{t.label} (₦{t.fee})</option>)}
                  </select>
                </label>
                <label>
                  Anything else? (optional)
                  <input value={visitReason} maxLength={200}
                    onChange={(e) => setVisitReason(e.target.value)} />
                </label>
                <p style={{ fontSize: 13, margin: 0 }}>
                  Your coverage ({profile.category}) comes from your file. Insured patients are cleared by the
                  verification desk when they arrive. For an emergency, come straight to the hospital.
                </p>
                {visitError && <p role="alert" style={{ color: "#b91c1c" }}>{visitError}</p>}
                <button type="submit" disabled={visitBusy}>{visitBusy ? "Scheduling…" : "Schedule visit"}</button>
              </form>
            )}
          </section>
        )}
        {profile && view === "history" && (
          <section>
            <button type="button" onClick={() => setView("overview")}>Back to dashboard</button>
            <h2>My history</h2>
            {!history && <p>Loading history…</p>}
            {history?.visits?.length === 0 && history?.audit?.length === 0 && <p>No visit or account history yet.</p>}
            {history?.visits?.map((visit) => (
              <article key={`${visit.patientId}-${visit.createdAt}`} style={{ borderBottom: "1px solid #ddd", padding: "10px 0" }}>
                <strong>{visit.createdAt ? new Date(visit.createdAt).toLocaleString() : "Visit"}</strong>
                <div>
                  {visit.purposeLabel ? visit.purposeLabel + " · " : ""}Queue #{visit.queueNumber || "—"} · {visit.status || "—"}
                  {visit.paymentStatus ? " · " + visit.paymentStatus : ""}
                </div>
              </article>
            ))}
            {history?.audit?.map((item) => (
              <article key={item.id} style={{ borderBottom: "1px solid #ddd", padding: "10px 0" }}>
                <strong>{item.action.replace(/_/g, " ")}</strong>
                {item.at && <div>{new Date(item.at).toLocaleString()}</div>}
              </article>
            ))}
          </section>
        )}
        {profile && view === "queue" && (
          <section>
            <button type="button" onClick={() => setView("overview")}>Back to dashboard</button>
            <h2>My queue position</h2>
            {queueBusy && <p>Checking your position…</p>}
            {queueError && <p role="alert" style={{ color: "#b91c1c" }}>{queueError}</p>}
            {queueStatus && queueStatus.status === "NOT_CHECKED_IN" && (
              <p>You are not in today's queue. Schedule a visit to join it.</p>
            )}
            {queueStatus && queueStatus.status !== "NOT_CHECKED_IN" && (
              <>
                <p>Queue number: <strong>{queueStatus.queueNumber}</strong>
                  {queueStatus.visitRef && <> · Visit reference {queueStatus.visitRef}</>}</p>
                <p>Status: {queueStatus.status}</p>
                {queueStatus.paymentStatus === "PENDING_PAYMENT" && (
                  <p>Your place counts once the cashier records your payment of ₦{queueStatus.feeDue}.</p>
                )}
                {queueStatus.paymentStatus === "PENDING_COVERAGE" && (
                  <p>Your place counts once the verification desk confirms your insurance.</p>
                )}
                {queueStatus.position != null && <p>People ahead of you: {queueStatus.position - 1}</p>}
                {queueStatus.estimatedWaitMinutes != null && (
                  <p>Estimated wait: about {queueStatus.estimatedWaitMinutes} min</p>
                )}
              </>
            )}
          </section>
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
