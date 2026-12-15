import { useState } from "react";

// Must match CONSENT_VERSION in the patient-register Lambda. Change both together
// whenever the notice text below changes.
export const CONSENT_VERSION = "2026-12-v1";

const emptyContact = { name: "", relationship: "", phone: "" };

const initial = {
  fullName: "",
  dob: "",
  sex: "",
  email: "",
  phone: "",
  altPhone: "",
  address: "",
  occupation: "",
  nin: "",
  idType: "",
  category: "SELF_PAY",
  conditions: "",
  allergies: "",
  guardian: { ...emptyContact },
  emergencyContact: { ...emptyContact },
  consentAccepted: false,
  healthDataConsent: false,
};

function ageFromDob(dob) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dob)) return null;
  const [y, m, d] = dob.split("-").map(Number);
  const now = new Date();
  let age = now.getFullYear() - y;
  if (now.getMonth() + 1 < m || (now.getMonth() + 1 === m && now.getDate() < d)) age -= 1;
  return age >= 0 && age < 130 ? age : null;
}

const errStyle = { color: "#b91c1c", fontSize: 13 };

// mode "self": the patient fills it in. mode "staff": reception fills it in with the patient.
export default function PatientRegistrationForm({ mode, onSubmit, onDone, defaultEmail = "" }) {
  const [form, setForm] = useState({ ...initial, email: defaultEmail });
  const [fieldErrors, setFieldErrors] = useState({});
  const [error, setError] = useState("");
  const [existing, setExisting] = useState(null);
  const [busy, setBusy] = useState(false);

  const age = ageFromDob(form.dob);
  const isMinor = age !== null && age < 18;
  const hasHealthInfo = form.conditions.trim() !== "" || form.allergies.trim() !== "";
  const staff = mode === "staff";

  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value });
  const setContact = (group, key) => (e) =>
    setForm({ ...form, [group]: { ...form[group], [key]: e.target.value } });
  const fe = (key) => fieldErrors[key] && <div role="alert" style={errStyle}>{fieldErrors[key]}</div>;

  async function submit(e) {
    e.preventDefault();
    setError("");
    setFieldErrors({});
    setExisting(null);
    setBusy(true);
    try {
      const payload = {
        ...form,
        consentVersion: CONSENT_VERSION,
        guardian: isMinor ? form.guardian : undefined,
        healthDataConsent: hasHealthInfo ? form.healthDataConsent : false,
      };
      const result = await onSubmit(payload);
      onDone(result);
    } catch (err) {
      const data = err.data || {};
      if (data.error === "VALIDATION_FAILED") {
        setFieldErrors(data.fields || {});
        setError("Some details need attention. See the messages below.");
      } else if (data.error === "FILE_EXISTS") {
        setExisting(data.candidates || []);
        setError(data.message);
      } else {
        setError(err.message);
      }
    } finally {
      setBusy(false);
    }
  }

  const contactFields = (group, label) => (
    <fieldset style={{ display: "grid", gap: 8 }}>
      <legend>{label}</legend>
      <input placeholder="Full name" value={form[group].name} onChange={setContact(group, "name")} />
      {fe(`${group}.name`)}
      <input placeholder="Relationship (for example Mother, Husband)" value={form[group].relationship}
        onChange={setContact(group, "relationship")} />
      {fe(`${group}.relationship`)}
      <input type="tel" placeholder="Phone number" value={form[group].phone} onChange={setContact(group, "phone")} />
      {fe(`${group}.phone`)}
    </fieldset>
  );

  return (
    <form onSubmit={submit} style={{ display: "grid", gap: 14, maxWidth: 520 }}>
      <fieldset style={{ display: "grid", gap: 8 }}>
        <legend>Personal details</legend>
        <label>Full name<input value={form.fullName} onChange={set("fullName")} /></label>
        {fe("fullName")}
        <label>Date of birth
          <input type="date" value={form.dob} onChange={set("dob")} max={new Date().toISOString().split("T")[0]} />
        </label>
        {age !== null && <div>Age: {age} {age === 1 ? "year" : "years"}</div>}
        {fe("dob")}
        <label>Sex
          <select value={form.sex} onChange={set("sex")}>
            <option value="">Select…</option>
            <option value="MALE">Male</option>
            <option value="FEMALE">Female</option>
            <option value="OTHER">Other</option>
          </select>
        </label>
        {fe("sex")}
        <label>Email address{staff ? " (optional)" : ""}
          <input type="email" value={form.email} onChange={set("email")} />
        </label>
        {fe("email")}
        <label>Phone number<input type="tel" value={form.phone} onChange={set("phone")} /></label>
        {fe("phone")}
        <label>Alternative phone number (optional)
          <input type="tel" value={form.altPhone} onChange={set("altPhone")} />
        </label>
        {fe("altPhone")}
        <label>Residential address<textarea rows={2} value={form.address} onChange={set("address")} /></label>
        {fe("address")}
        <label>Occupation (optional)<input value={form.occupation} onChange={set("occupation")} /></label>
        {fe("occupation")}
      </fieldset>

      <fieldset style={{ display: "grid", gap: 8 }}>
        <legend>Identification</legend>
        <label>NIN (recommended, optional)
          <input inputMode="numeric" maxLength={11} value={form.nin} onChange={set("nin")} />
        </label>
        {fe("nin")}
        <label>Means of ID
          <select value={form.idType} onChange={set("idType")}>
            <option value="">Select…</option>
            <option value="NIN_SLIP">NIN slip</option>
            <option value="PASSPORT">International passport</option>
            <option value="DRIVERS_LICENCE">Driver's licence</option>
            <option value="VOTERS_CARD">Voter's card</option>
            <option value="NONE">None</option>
          </select>
        </label>
        {fe("idType")}
        <label>Patient category
          <select value={form.category} onChange={set("category")}>
            <option value="SELF_PAY">Self-pay</option>
            <option value="HMO">HMO</option>
            <option value="NHIA">NHIA</option>
            <option value="CORPORATE">Corporate</option>
            <option value="REFERRAL">Referral</option>
            <option value="OTHER">Other</option>
          </select>
        </label>
        {fe("category")}
      </fieldset>

      <fieldset style={{ display: "grid", gap: 8 }}>
        <legend>Health information (optional)</legend>
        <label>Underlying medical conditions<textarea rows={2} value={form.conditions} onChange={set("conditions")} /></label>
        {fe("conditions")}
        <label>Allergies<textarea rows={2} value={form.allergies} onChange={set("allergies")} /></label>
        {fe("allergies")}
        {hasHealthInfo && (
          <label>
            <input type="checkbox" checked={form.healthDataConsent}
              onChange={(e) => setForm({ ...form, healthDataConsent: e.target.checked })} />{" "}
            I agree that the hospital may record this health information in my file.
          </label>
        )}
        {fe("healthDataConsent")}
      </fieldset>

      {isMinor && contactFields("guardian", "Parent or guardian (required for under 18)")}
      {contactFields("emergencyContact", "Emergency contact")}

      <details>
        <summary>Privacy notice (draft: the hospital must review and approve this text)</summary>
        <p>The hospital collects your personal and health details to open your patient file, identify you
          correctly at each visit, run the queue and provide your care. Only authorised hospital staff can see
          your file, and every sensitive record is protected and logged. Your NIN and health information are
          stored in encrypted form. We do not sell your information. You may ask the hospital to see or correct
          your details. If you are under 18, a parent or guardian must agree for you.</p>
      </details>
      <label>
        <input type="checkbox" checked={form.consentAccepted}
          onChange={(e) => setForm({ ...form, consentAccepted: e.target.checked })} />{" "}
        {staff
          ? "The patient has read, or has had read to them, the privacy notice and agrees."
          : "I have read the privacy notice and I agree."}
      </label>
      {fe("consentAccepted")}
      {fe("consentVersion")}

      {existing && existing.length > 0 && (
        <section style={{ border: "1px solid #d97706", padding: 12 }}>
          <strong>Existing file found</strong>
          <ul>
            {existing.map((c) => (
              <li key={c.cardNumber}>
                {c.displayName}, born {c.dob || "unknown"},{" "}
                {c.fileStatus === "PENDING_PAYMENT"
                  ? <>awaiting the file-opening fee, reference <strong>{c.registrationRef}</strong></>
                  : <>card <strong>{c.cardNumber}</strong></>}
              </li>
            ))}
          </ul>
        </section>
      )}

      {error && <p role="alert" style={{ color: "#b91c1c" }}>{error}</p>}
      <button type="submit" disabled={busy}>
        {busy ? "Please wait…" : staff ? "Open patient file" : "Get my card number"}
      </button>
    </form>
  );
}
