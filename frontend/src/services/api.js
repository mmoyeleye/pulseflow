import { getIdToken, getPatientIdToken, signOut, signOutPatient } from "./auth";

const API_URL = import.meta.env.VITE_API_URL;

async function request(path, options = {}) {
  const { auth, patient, ...rest } = options;
  const headers = { "Content-Type": "application/json" };

  if (auth !== false) {
    const token = patient ? await getPatientIdToken() : await getIdToken();
    if (!token) {
      const err = new Error("Please sign in");
      err.status = 401;
      err.code = "UNAUTHENTICATED";
      throw err;
    }
    headers.Authorization = token;
  }

  const response = await fetch(API_URL + path, { ...rest, headers });

  let data = null;
  try {
    data = await response.json();
  } catch (e) {
    data = null;
  }

  if (!response.ok) {
    if (response.status === 401 && auth !== false) {
      if (patient) signOutPatient();
      else signOut();
    }
    const err = new Error(
      (data && data.message) || "Request failed (" + response.status + ")",
    );
    err.status = response.status;
    err.code = data && data.error;
    err.data = data;
    throw err;
  }
  return data;
}

// Old signature, kept so nothing else breaks
export const checkIn = (name, phone, patientType) =>
  request("/checkin", {
    method: "POST",
    body: JSON.stringify({ name, phone, patientType }),
  });

// Reception: a visit for an existing file (cardNumber) or a walk-in (name + phone)
export const checkInVisit = (payload) =>
  request("/checkin", {
    method: "POST",
    body: JSON.stringify(payload),
  });

export const getQueue = (dept = "GOPD") => request("/queue/" + dept);

export const getPatientStatus = (patientId) =>
  request("/patients/" + patientId);

export const callNextPatient = (dept = "GOPD") =>
  request("/queue/" + dept + "/call-next", { method: "POST" });

export const updatePatientStatus = (patientId, version, status) =>
  request("/patients/" + patientId + "/status", {
    method: "PATCH",
    body: JSON.stringify({ expectedVersion: version, status }),
  });

// Public: the card number is all a patient needs to see their place in the queue
export const lookupStatus = (cardNumber) =>
  request("/status/lookup", {
    method: "POST",
    auth: false,
    body: JSON.stringify({ cardNumber }),
  });

// Public: a patient opens their own file and gets a card number
export const registerSelf = (payload) =>
  request("/register", {
    method: "POST",
    patient: true,
    body: JSON.stringify(payload),
  });

export const getMyPatientProfile = () =>
  request("/patient/profile", { patient: true });

export const getMyPatientHistory = () =>
  request("/patient/history", { patient: true });

// Reception: register a new patient at the desk
export const registerPatientStaff = (payload) =>
  request("/patients", {
    method: "POST",
    body: JSON.stringify(payload),
  });

// Records officer: background duplicate review
export const listDuplicates = () => request("/duplicates");

export const resolveDuplicate = (cardNumber, decision, ofCard) =>
  request("/duplicates/" + cardNumber + "/resolve", {
    method: "POST",
    body: JSON.stringify({ decision, ofCard }),
  });

// Public: check a file with the registration reference + date of birth
export const lookupFile = (registrationRef, dob) =>
  request("/register/status", {
    method: "POST",
    auth: false,
    body: JSON.stringify({ registrationRef, dob }),
  });

export const schedulePatientVisit = (payload) =>
  request("/patient/visit", {
    method: "POST",
    patient: true,
    body: JSON.stringify(payload),
  });

// Cashier desk
export const cashierGetFile = (ref) => request("/cashier/files/" + encodeURIComponent(ref));

export const cashierPay = (ref, amount, method, reference, confirmSelfPay = false) =>
  request("/cashier/files/" + encodeURIComponent(ref) + "/payment", {
    method: "POST",
    body: JSON.stringify({ amount, method, reference, confirmSelfPay }),
  });

export const cashierExempt = (ref, reason, note) =>
  request("/cashier/files/" + encodeURIComponent(ref) + "/exemption", {
    method: "POST",
    body: JSON.stringify({ reason, note }),
  });

export const cashierPayments = () => request("/cashier/payments");

// Supervisor: void a mistaken payment
export const cashierVoid = (receiptNo, reason) =>
  request("/cashier/payments/" + encodeURIComponent(receiptNo) + "/void", {
    method: "POST",
    body: JSON.stringify({ reason }),
  });

// Supervisor: audit log
export const listAudit = (params = {}) => {
  const q = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => v && q.set(k, v));
  const qs = q.toString();
  return request("/audit" + (qs ? "?" + qs : ""));
};

export const listMyActivity = () => listAudit({ mine: "true", limit: 100 });

// Public: purposes of visit and their fees
export const getVisitTypes = () => request("/visit-types", { auth: false });

// Public: set a PIN (registration reference + date of birth prove it is you)
export const setPin = (registrationRef, dob, pin) =>
  request("/pin/set", {
    method: "POST",
    auth: false,
    body: JSON.stringify({ registrationRef, dob, pin }),
  });

// Public: book a visit from the phone
export const bookVisit = (cardNumber, pin, purpose, note) =>
  request("/visits", {
    method: "POST",
    auth: false,
    body: JSON.stringify({ cardNumber, pin, purpose, note }),
  });

// Reception: clear a patient's PIN
export const resetPin = (cardNumber) =>
  request("/patients/" + encodeURIComponent(cardNumber) + "/reset-pin", { method: "POST" });

// Cashier / verification: visit payments
export const visitGet = (ref) => request("/cashier/visits/" + encodeURIComponent(ref));

export const visitPay = (ref, amount, method, reference, confirmSelfPay = false) =>
  request("/cashier/visits/" + encodeURIComponent(ref) + "/payment", {
    method: "POST",
    body: JSON.stringify({ amount, method, reference, confirmSelfPay }),
  });

export const visitCoverage = (ref, note) =>
  request("/cashier/visits/" + encodeURIComponent(ref) + "/coverage", {
    method: "POST",
    body: JSON.stringify({ note }),
  });

export const visitWaiver = (ref, note) =>
  request("/cashier/visits/" + encodeURIComponent(ref) + "/waiver", {
    method: "POST",
    body: JSON.stringify({ note }),
  });

// Emergency desk: a patient with no file, linked to a file later
export const emergencyRegister = (payload) =>
  request("/emergency", { method: "POST", body: JSON.stringify(payload) });

export const emergencyOpen = () => request("/emergency/open");

export const emergencyLink = (visitRef, payload) =>
  request("/emergency/" + encodeURIComponent(visitRef) + "/link", {
    method: "POST",
    body: JSON.stringify(payload),
  });

// Fees: staff read, supervisor changes
export const getStaffFees = () => request("/config/fees");

export const saveFees = (fees) =>
  request("/config/fees", { method: "POST", body: JSON.stringify({ fees }) });
