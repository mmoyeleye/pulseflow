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

const READY = ["PAID", "COVERED", "WAIVED", "NOT_REQUIRED"];

const PAY_TEXT = {
  PENDING_PAYMENT: ["warn", "Awaiting payment"],
  PENDING_COVERAGE: ["warn", "Awaiting insurance check"],
  PAID: ["ok", "Paid"],
  COVERED: ["ok", "Insurance confirmed"],
  WAIVED: ["ok", "Fee waived"],
  NOT_REQUIRED: ["ok", "No payment needed"],
};

const FILE_TEXT = {
  PENDING_PAYMENT: ["warn", "Awaiting file-opening fee"],
  ACTIVE: ["ok", "File active"],
};

const ACTION_TEXT = {
  PROFILE_CREATED: "Patient file started",
  FILE_FEE_PAID: "File-opening fee paid",
  FILE_FEE_EXEMPTED: "File-opening fee covered by insurance or waived",
  PATIENT_CHECKED_IN: "Visit registered",
  PATIENT_CALLED: "Called to see the doctor",
  VISIT_COMPLETED: "Consultation completed",
  VISIT_FEE_PAID: "Visit fee paid",
  VISIT_COVERAGE_CONFIRMED: "Insurance cover confirmed",
  VISIT_FEE_WAIVED: "Visit fee waived",
  VISIT_BOOKED: "Visit booked from phone",
  PIN_SET: "PIN set",
};

// Where the patient is in the journey. Returns the index of the step to act on now.
function journey(profile, today) {
  const hasVisit = today && today.status && today.status !== "NOT_CHECKED_IN";
  const paid = hasVisit && READY.includes(today.paymentStatus || "PAID");
  const steps = [
    { title: "Open your patient file", done: Boolean(profile) },
    { title: "Pay the file-opening fee", done: profile?.fileStatus === "ACTIVE" },
    { title: "Book today's visit", done: Boolean(hasVisit) },
    { title: "Pay the visit fee or get insurance cleared", done: Boolean(paid) },
    { title: "Wait to be called", done: Boolean(hasVisit && today.status === "COMPLETED") },
  ];
  const now = steps.findIndex((s) => !s.done);
  return { steps, now };
}

function waitText(today) {
  if (!today || today.position == null) return null;
  if (today.position === 1) return "You are next.";
  return `${today.position - 1} ahead of you, about ${today.estimatedWaitMinutes} minutes.`;
}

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
  const [historyError, setHistoryError] = useState("");
  const [profileMissing, setProfileMissing] = useState(false);
  const [loading, setLoading] = useState(false);
  const [view, setView] = useState("overview");
  const [types, setTypes] = useState([]);
  const [purpose, setPurpose] = useState("");
  const [visitReason, setVisitReason] = useState("");
  const [visitResult, setVisitResult] = useState(null);
  const [visitError, setVisitError] = useState("");
  const [visitBusy, setVisitBusy] = useState(false);
  const [today, setToday] = useState(null);
  const [queueError, setQueueError] = useState("");
  const [queueBusy, setQueueBusy] = useState(false);

  useEffect(() => {
    getVisitTypes().then((d) => setTypes(d.purposes)).catch(() => {});
  }, []);

  async function refreshToday(p) {
    const prof = p || profile;
    if (!prof || prof.fileStatus !== "ACTIVE" || !prof.cardNumber) {
      setToday(null);
      return;
    }
    setQueueBusy(true);
    setQueueError("");
    try {
      setToday(await lookupStatus(prof.cardNumber));
    } catch (err) {
      setQueueError(err.message);
    } finally {
      setQueueBusy(false);
    }
  }

  async function loadHistory() {
    setHistoryError("");
    try {
      setHistory(await getMyPatientHistory());
    } catch (err) {
      if (err.code === "PROFILE_NOT_FOUND") setHistory({ visits: [], audit: [] });
      else setHistoryError(err.message);
    }
  }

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
        refreshToday(profileData.profile);
        loadHistory();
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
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
      setVisitResult(await schedulePatientVisit({ purpose, note: visitReason.trim() }));
      refreshToday();
      loadHistory();
    } catch (err) {
      setVisitError(err.message);
    } finally {
      setVisitBusy(false);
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
      loadHistory();
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  const back = <button type="button" onClick={() => setView("overview")}>← Back to dashboard</button>;

  /* ---------- signed in ---------- */
  if (session) {
    const { steps, now } = journey(profile, today);
    const fileBadge = profile && (FILE_TEXT[profile.fileStatus] || ["", profile.fileStatus]);
    const todayPay = today && today.paymentStatus && (PAY_TEXT[today.paymentStatus] || ["", today.paymentStatus]);
    const hasVisit = today && today.status && today.status !== "NOT_CHECKED_IN";

    return (
      <main className="page-content">
        <div className="row-between" style={{ marginBottom: 12 }}>
          <div>
            <h1 style={{ marginBottom: 2 }}>{profile ? `Hello, ${profile.name.split(" ")[0]}` : "My patient account"}</h1>
            <span className="muted">{session.email}</span>
          </div>
          <button type="button" onClick={signOutPatient}>Sign out</button>
        </div>

        {error && <p role="alert" className="alert">{error}</p>}
        {loading && <p className="muted">Loading your dashboard…</p>}

        {!loading && profileMissing && view === "overview" && (
          <div className="card">
            <h2>Welcome</h2>
            <p>Your account is ready. Add your personal details once to open your patient file and get your card number.</p>
            <button type="button" className="btn-primary" onClick={() => setView("complete-profile")}>
              Open my patient file
            </button>
          </div>
        )}
        {!loading && profileMissing && view === "complete-profile" && (
          <section className="stack">
            {back}
            <h2>Open your patient file</h2>
            <PatientRegistrationForm mode="self" defaultEmail={session.email} onSubmit={registerSelf} onDone={completeProfile} />
          </section>
        )}

        {profile && view === "overview" && (
          <div className="stack">
            <div className="card">
              <div className="row-between">
                <div>
                  <p className="muted" style={{ margin: 0 }}>Card number</p>
                  <p className="big" style={{ margin: 0 }}>{profile.cardNumber || "Not issued yet"}</p>
                </div>
                <span className={"badge " + fileBadge[0]}>{fileBadge[1]}</span>
              </div>
              {profile.fileStatus === "PENDING_PAYMENT" && (
                <p className="alert warn" style={{ marginTop: 12, marginBottom: 0 }}>
                  Take reference <strong>{profile.registrationRef}</strong> to the cashier and pay ₦{profile.feeDue} to get your card number.
                </p>
              )}
            </div>

            {hasVisit && (
              <div className="card">
                <div className="row-between">
                  <h3 style={{ margin: 0 }}>Today's visit</h3>
                  {todayPay && <span className={"badge " + todayPay[0]}>{todayPay[1]}</span>}
                </div>
                <dl className="kv" style={{ marginTop: 10 }}>
                  <dt>Visit reference</dt><dd>{today.visitRef || "—"}</dd>
                  <dt>Reason</dt><dd>{today.purpose || "—"}</dd>
                  <dt>Queue number</dt><dd>{today.queueNumber}</dd>
                  <dt>Status</dt><dd>{today.status === "CHECKED_IN" ? "Waiting" : today.status === "CALLED" ? "Being seen" : "Completed"}</dd>
                </dl>
                {today.paymentStatus === "PENDING_PAYMENT" && (
                  <p className="alert warn" style={{ marginTop: 12, marginBottom: 0 }}>
                    Pay ₦{today.feeDue} at the cashier with reference {today.visitRef}. Your place counts once payment is recorded.
                  </p>
                )}
                {today.paymentStatus === "PENDING_COVERAGE" && (
                  <p className="alert warn" style={{ marginTop: 12, marginBottom: 0 }}>
                    The verification desk will confirm your insurance when you arrive.
                  </p>
                )}
                {waitText(today) && <p style={{ marginTop: 12, marginBottom: 0 }}><strong>{waitText(today)}</strong></p>}
                <button type="button" style={{ marginTop: 12 }} onClick={() => refreshToday()} disabled={queueBusy}>
                  {queueBusy ? "Refreshing…" : "Refresh"}
                </button>
              </div>
            )}

            <div className="card">
              <h3>Your journey</h3>
              <ol className="steps">
                {steps.map((s, i) => (
                  <li key={s.title} className={s.done ? "done" : i === now ? "now" : ""}>
                    <span className="dot">{s.done ? "✓" : i + 1}</span>
                    <span className="title">{s.title}</span>
                  </li>
                ))}
              </ol>
            </div>

            <div className="grid grid-2">
              <button type="button" className="card tile" disabled={profile.fileStatus !== "ACTIVE"} onClick={() => { setVisitResult(null); setView("schedule"); }}>
                <strong>Book a visit</strong><span>{profile.fileStatus === "ACTIVE" ? "Choose why you are coming" : "Available once your file is active"}</span>
              </button>
              <button type="button" className="card tile" onClick={() => setView("history")}>
                <strong>My history</strong><span>Past visits and file activity</span>
              </button>
              <button type="button" className="card tile" onClick={() => setView("file")}>
                <strong>My file</strong><span>Details, reference and coverage</span>
              </button>
              <button type="button" className="card tile" onClick={() => setView("payment")}>
                <strong>Payments</strong><span>What you owe and how to pay</span>
              </button>
            </div>
          </div>
        )}

        {profile && view === "file" && (
          <section className="stack">
            {back}
            <div className="card">
              <h2>My patient file</h2>
              <dl className="kv">
                <dt>Name</dt><dd>{profile.name}</dd>
                <dt>Card number</dt><dd>{profile.cardNumber || "Issued after payment"}</dd>
                <dt>Registration reference</dt><dd>{profile.registrationRef}</dd>
                <dt>File status</dt><dd>{profile.fileStatus}</dd>
                <dt>Coverage</dt><dd>{profile.category}</dd>
                <dt>Date of birth</dt><dd>{profile.dob}</dd>
                <dt>Phone</dt><dd>{profile.phone || "Not provided"}</dd>
                <dt>Address</dt><dd>{profile.address || "Not provided"}</dd>
              </dl>
            </div>
          </section>
        )}

        {profile && view === "payment" && (
          <section className="stack">
            {back}
            <div className="card">
              <h2>Payments</h2>
              {profile.fileStatus === "PENDING_PAYMENT" ? (
                <>
                  <p>File-opening fee: <strong>₦{profile.feeDue}</strong></p>
                  <p>Registration reference: <strong>{profile.registrationRef}</strong></p>
                  <p className="muted">Take this reference to the hospital cashier. The cashier records your payment and issues your card number.</p>
                </>
              ) : (
                <p>File-opening fee: <strong>{profile.feeStatus === "EXEMPT" ? "covered" : "paid"}</strong>. Nothing is due.</p>
              )}
              {hasVisit ? (
                <div style={{ marginTop: 14 }}>
                  <h3>Today's visit ({today.purpose || "visit"})</h3>
                  <p>Visit reference: <strong>{today.visitRef}</strong></p>
                  {today.paymentStatus === "PENDING_PAYMENT" && <p>Fee: <strong>₦{today.feeDue}</strong>. Pay at the cashier and show the reference.</p>}
                  {today.paymentStatus === "PENDING_COVERAGE" && <p>The verification desk will confirm your insurance cover.</p>}
                  {READY.includes(today.paymentStatus) && <p className="alert ok">Cleared. You can be called.</p>}
                </div>
              ) : profile.fileStatus === "ACTIVE" ? (
                <p className="muted">You have no visit today, so there is nothing to pay.</p>
              ) : null}
            </div>
          </section>
        )}

        {profile && view === "schedule" && (
          <section className="stack">
            {back}
            {visitResult ? (
              <div className="card" role="status">
                <p className="badge ok">Visit booked</p>
                <h2 style={{ marginTop: 10 }}>{visitResult.purposeLabel}</h2>
                <p className="muted" style={{ margin: 0 }}>Visit reference</p>
                <p className="big">{visitResult.visitRef}</p>
                <p>Queue number <strong>{visitResult.queueNumber}</strong>
                  {visitResult.paymentStatus === "PENDING_PAYMENT" && <> · Fee <strong>₦{visitResult.feeDue}</strong></>}</p>
                {visitResult.estimatedWaitMinutes && (
                  <p className="muted">
                    About {visitResult.peopleAhead} ahead of you, roughly {visitResult.estimatedWaitMinutes.low} to{" "}
                    {visitResult.estimatedWaitMinutes.high} minutes once you are cleared.
                  </p>
                )}
                <p className="alert info">{visitResult.instructions}</p>
                <button type="button" onClick={() => setView("overview")}>Back to dashboard</button>
              </div>
            ) : (
              <form onSubmit={scheduleVisit} className="card stack">
                <h2 style={{ margin: 0 }}>Book a visit</h2>
                <label>
                  Why are you coming?
                  <select value={purpose} required onChange={(e) => setPurpose(e.target.value)}>
                    <option value="">Select…</option>
                    {types.map((t) => <option key={t.key} value={t.key}>{t.label} (₦{t.fee})</option>)}
                  </select>
                </label>
                <label>
                  Anything else? (optional)
                  <input value={visitReason} maxLength={200} onChange={(e) => setVisitReason(e.target.value)} />
                </label>
                <p className="muted" style={{ margin: 0 }}>
                  Your coverage ({profile.category}) comes from your file. Insured patients are cleared by the
                  verification desk when they arrive. For an emergency, go straight to the hospital.
                </p>
                {visitError && <p role="alert" className="alert">{visitError}</p>}
                <button type="submit" disabled={visitBusy}>{visitBusy ? "Booking…" : "Book visit"}</button>
              </form>
            )}
          </section>
        )}

        {profile && view === "history" && (
          <section className="stack">
            {back}
            <div className="card">
              <h2>My visits</h2>
              {historyError && <p role="alert" className="alert">Could not load your history: {historyError}</p>}
              {!history && !historyError && <p className="muted">Loading…</p>}
              {history && history.visits.length === 0 && <p className="muted">No visits yet.</p>}
              {history && history.visits.map((v) => (
                <div key={`${v.patientId}-${v.createdAt}`} className="row-between" style={{ borderTop: "1px solid var(--line)", padding: "10px 0" }}>
                  <div>
                    <strong>{v.purposeLabel || "Visit"}</strong>
                    <div className="muted">
                      {v.createdAt ? new Date(v.createdAt).toLocaleString("en-NG", { timeZone: "Africa/Lagos", dateStyle: "medium", timeStyle: "short" }) : ""}
                      {v.queueNumber ? ` · queue ${v.queueNumber}` : ""}
                    </div>
                  </div>
                  <span className="badge">{v.status === "COMPLETED" ? "Completed" : v.status === "CALLED" ? "Seen" : "Waiting"}</span>
                </div>
              ))}
            </div>
            {history && history.audit.length > 0 && (
              <div className="card">
                <h3>File activity</h3>
                <ul className="timeline">
                  {history.audit.map((a) => (
                    <li key={a.id}>
                      <strong>{ACTION_TEXT[a.action] || a.action.replace(/_/g, " ").toLowerCase()}</strong>
                      <div className="muted">{a.at ? new Date(a.at).toLocaleString("en-NG", { timeZone: "Africa/Lagos", dateStyle: "medium", timeStyle: "short" }) : ""}</div>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>
        )}
      </main>
    );
  }

  /* ---------- signed out ---------- */
  return (
    <main className="page-content" style={{ maxWidth: 440 }}>
      <div className="card stack">
        <h1 style={{ marginBottom: 0 }}>{mode === "signup" ? "Create your account" : "Patient sign in"}</h1>
        <div className="row">
          <button type="button" className={mode === "signin" ? "btn-primary" : ""} onClick={() => { setMode("signin"); setError(""); }}>Sign in</button>
          <button type="button" className={mode === "signup" ? "btn-primary" : ""} onClick={() => { setMode("signup"); setError(""); }}>Create account</button>
        </div>
        <form onSubmit={submit} className="stack">
          {mode === "signup" && !needsConfirmation && (
            <label>Full name<input value={name} onChange={(e) => setName(e.target.value)} required autoComplete="name" /></label>
          )}
          <label>Email<input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" /></label>
          {!needsConfirmation ? (
            <label>Password
              <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={10}
                autoComplete={mode === "signup" ? "new-password" : "current-password"} />
              {mode === "signup" && <span className="muted" style={{ fontWeight: 400 }}>At least 10 characters with upper case, lower case and a number.</span>}
            </label>
          ) : (
            <label>Verification code from your email<input value={code} onChange={(e) => setCode(e.target.value)} required inputMode="numeric" /></label>
          )}
          {error && <p role="alert" className="alert">{error}</p>}
          <button type="submit" disabled={busy}>
            {busy ? "Please wait…" : needsConfirmation ? "Verify email" : mode === "signup" ? "Create account" : "Sign in"}
          </button>
        </form>
      </div>
    </main>
  );
}
