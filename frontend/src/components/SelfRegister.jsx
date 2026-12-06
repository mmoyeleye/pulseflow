import { useState } from "react";
import { registerSelf } from "../services/api";
import PatientRegistrationForm from "./PatientRegistrationForm";

export default function SelfRegister() {
  const [result, setResult] = useState(null);

  if (result) {
    return (
      <main className="page-content" style={{ maxWidth: 520, margin: "0 auto" }}>
        <h2>Your file is open, {result.name}</h2>
        <p>Your card number:</p>
        <p style={{ fontSize: 28, fontWeight: "bold", letterSpacing: 2 }}>{result.cardNumber}</p>
        <p>
          This number is permanent. Save or screenshot it. Every time you visit, tell reception your
          card number and the reason for your visit, and bring a means of ID the first time so they can
          confirm your file. You can then use the card number here to check your place in the queue.
        </p>
      </main>
    );
  }

  return (
    <main className="page-content" style={{ maxWidth: 520, margin: "0 auto" }}>
      <h2>Open your patient file</h2>
      <p>Do this once. You will get a permanent card number.</p>
      <PatientRegistrationForm mode="self" onSubmit={registerSelf} onDone={setResult} />
    </main>
  );
}
