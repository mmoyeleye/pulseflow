import { useState } from "react";
import { registerSelf } from "../services/api";
import { getPatientSession } from "../services/auth";
import PatientRegistrationForm from "./PatientRegistrationForm";

export default function SelfRegister({ onNavigate }) {
  const [result, setResult] = useState(null);
  const session = getPatientSession();
  if (!session) {
    return (
      <main className="page-content">
        <div className="card">
          <h2>Sign in to open a file</h2>
          <p className="muted">Create or sign in to your patient account first, then come back here.</p>
          <button type="button" className="btn-primary" onClick={() => onNavigate("account")}>
            Sign in or create an account
          </button>
        </div>
      </main>
    );
  }

  if (result) {
    return (
      <main className="page-content">
        <div className="card">
          <p className="badge ok">File started</p>
          <h2 style={{ marginTop: 10 }}>Thank you, {result.name}</h2>
          <p className="muted">Your registration reference</p>
          <p className="big">{result.registrationRef}</p>
          <p>
            Save or screenshot this reference. Take it to the cashier and pay the file-opening fee of{" "}
            <strong>₦{result.feeDue}</strong> (or show your insurance). Your permanent card number is issued after that.
          </p>
          <p className="muted">Bring a means of ID the first time so reception can confirm your file.</p>
          <button type="button" onClick={() => onNavigate("account")}>Go to my dashboard</button>
        </div>
      </main>
    );
  }

  return (
    <main className="page-content">
      <h2>Open your patient file</h2>
      <p className="muted">Do this once. You get a registration reference now and a permanent card number after the file-opening fee.</p>
      <PatientRegistrationForm mode="self" defaultEmail={session.email} onSubmit={registerSelf} onDone={setResult} />
    </main>
  );
}
