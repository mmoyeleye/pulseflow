import { useState } from "react";
import { registerPatientStaff } from "../services/api";
import PatientRegistrationForm from "./PatientRegistrationForm";

export default function ReceptionNewPatient() {
  const [result, setResult] = useState(null);
  const [formKey, setFormKey] = useState(0);

  if (result) {
    return (
      <section style={{ maxWidth: 520 }}>
        <h2>File started</h2>
        <p>{result.name}, age {result.age}</p>
        <p>Registration reference:</p>
        <p style={{ fontSize: 28, fontWeight: "bold", letterSpacing: 2 }}>{result.registrationRef}</p>
        <p>
          Give this reference to the patient and send them to the cashier. The file-opening fee is{" "}
          <strong>₦{result.feeDue}</strong>. Their card number is issued once the cashier records the payment.
        </p>
        {result.flaggedForReview && (
          <p>A possible duplicate was noticed. The patient can carry on as normal; a records officer will check it in the background.</p>
        )}
        <button onClick={() => { setResult(null); setFormKey(formKey + 1); }}>Register another patient</button>
      </section>
    );
  }

  return (
    <section>
      <h2>Register a new patient</h2>
      <PatientRegistrationForm key={formKey} mode="staff" onSubmit={registerPatientStaff} onDone={setResult} />
    </section>
  );
}
