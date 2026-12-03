import { getIdToken, signOut } from "./auth";

const API_URL = import.meta.env.VITE_API_URL;

async function request(path, options = {}) {
  const { auth, ...rest } = options;
  const headers = { "Content-Type": "application/json" };

  if (auth !== false) {
    const token = await getIdToken();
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
    if (response.status === 401 && auth !== false) signOut();
    const err = new Error(
      (data && data.message) || "Request failed (" + response.status + ")",
    );
    err.status = response.status;
    err.code = data && data.error;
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
export const registerSelf = (name, phone) =>
  request("/register", {
    method: "POST",
    auth: false,
    body: JSON.stringify({ name, phone }),
  });
