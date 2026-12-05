import { useState } from "react";
import { registerPatientStaff } from "../services/api";
import PatientRegistrationForm from "./PatientRegistrationForm";

export default function ReceptionNewPatient() {
  const [result, setResult] = useState(null);
  const [formKey, setFormKey] = useState(0);

  if (result) {
    return (
      <section style={{ maxWidth: 520 }}>
        <h2>Patient file opened</h2>
        <p>{result.name}, age {result.age}</p>
        <p>Card number:</p>
        <p style={{ fontSize: 28, fontWeight: "bold", letterSpacing: 2 }}>{result.cardNumber}</p>
        {result.flaggedForReview && (
          <p>A possible duplicate was noticed. The patient can carry on as normal; a records officer will check it in the background.</p>
        )}
        <p>Give the patient their card number. Next, use "Register visit" to add them to today's queue.</p>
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
