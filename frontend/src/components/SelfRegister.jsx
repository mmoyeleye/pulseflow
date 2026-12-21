import { useState } from "react";
import { registerSelf } from "../services/api";
import { getPatientSession } from "../services/auth";
import PatientRegistrationForm from "./PatientRegistrationForm";

export default function SelfRegister({ onNavigate }) {
  const [result, setResult] = useState(null);
  const session = getPatientSession();
  if (!session) {
    return (
      <main className="page-content" style={{ maxWidth: 520, margin: "0 auto" }}>
        <h2>Patient sign-in required</h2>
        <p>Create or sign in to your patient account before opening a file.</p>
        <button type="button" onClick={() => onNavigate("account")}>
          Patient sign in / register
        </button>
      </main>
    );
  }

  if (result) {
    return (
      <main className="page-content" style={{ maxWidth: 520, margin: "0 auto" }}>
        <h2>Thank you, {result.name}</h2>
        <p>Your registration reference:</p>
        <p style={{ fontSize: 28, fontWeight: "bold", letterSpacing: 2 }}>{result.registrationRef}</p>
        <p>
          Save or screenshot this reference. Take it to the cashier and pay the file-opening fee of{" "}
          <strong>₦{result.feeDue}</strong> (or show your insurance). After that your permanent card number is
          issued. You can see it under "My file" using this reference and your date of birth.
        </p>
        <p>Bring a means of ID the first time so reception can confirm your file.</p>
      </main>
    );
  }

  return (
    <main className="page-content" style={{ maxWidth: 520, margin: "0 auto" }}>
      <h2>Open your patient file</h2>
      <p>Do this once. You will get a registration reference, then a permanent card number after the file-opening fee.</p>
      <PatientRegistrationForm mode="self" defaultEmail={session.email} onSubmit={registerSelf} onDone={setResult} />
    </main>
  );
}
