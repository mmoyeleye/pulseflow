const REGION = import.meta.env.VITE_COGNITO_REGION;
const CLIENT_ID = import.meta.env.VITE_COGNITO_CLIENT_ID;
const KEY = "pf_auth";
const PATIENT_CLIENT_ID = import.meta.env.VITE_PATIENT_COGNITO_CLIENT_ID;
const PATIENT_KEY = "pf_patient_auth";

function notify() {
  window.dispatchEvent(new Event("pf-auth-change"));
}

function friendly(data, clientIdEnv) {
  if (data.__type === "NotAuthorizedException")
    return "Incorrect email or password";
  if (data.__type === "InvalidPasswordException")
    return data.message || "Password does not meet the rules";
  if (data.__type === "ResourceNotFoundException")
    return `Cognito app client was not found. Check ${clientIdEnv} against the matching deployment output and restart Vite.`;
  if (
    data.__type === "TooManyRequestsException" ||
    data.__type === "LimitExceededException"
  )
    return "Too many attempts. Wait a minute and try again";
  return data.message || "Sign-in failed";
}

async function cognito(target, body) {
  const res = await fetch("https://cognito-idp." + REGION + ".amazonaws.com/", {
    method: "POST",
    headers: {
      "Content-Type": "application/x-amz-json-1.1",
      "X-Amz-Target": "AWSCognitoIdentityProviderService." + target,
    },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(friendly(data, "VITE_COGNITO_CLIENT_ID"));
    err.code = data.__type;
    throw err;
  }
  return data;
}

async function patientCognito(target, body) {
  const res = await fetch("https://cognito-idp." + REGION + ".amazonaws.com/", {
    method: "POST",
    headers: {
      "Content-Type": "application/x-amz-json-1.1",
      "X-Amz-Target": "AWSCognitoIdentityProviderService." + target,
    },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(friendly(data, "VITE_PATIENT_COGNITO_CLIENT_ID (PatientUserPoolClientId)"));
    err.code = data.__type;
    throw err;
  }
  return data;
}

function readTokens() {
  try {
    return JSON.parse(sessionStorage.getItem(KEY));
  } catch (e) {
    return null;
  }
}

function saveTokens(result, previousRefresh) {
  const tokens = {
    idToken: result.IdToken,
    expiresAt: Date.now() + result.ExpiresIn * 1000,
    refreshToken: result.RefreshToken || previousRefresh,
  };
  sessionStorage.setItem(KEY, JSON.stringify(tokens));
  notify();
}

function decode(token) {
  const payload = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
  return JSON.parse(atob(payload));
}

// Returns { challenge: "NEW_PASSWORD_REQUIRED", session } or { ok: true }
export async function signIn(email, password) {
  const data = await cognito("InitiateAuth", {
    AuthFlow: "USER_PASSWORD_AUTH",
    ClientId: CLIENT_ID,
    AuthParameters: { USERNAME: email, PASSWORD: password },
  });
  if (data.ChallengeName === "NEW_PASSWORD_REQUIRED") {
    return { challenge: "NEW_PASSWORD_REQUIRED", session: data.Session };
  }
  saveTokens(data.AuthenticationResult);
  return { ok: true };
}

export async function completeNewPassword(email, newPassword, session) {
  const data = await cognito("RespondToAuthChallenge", {
    ChallengeName: "NEW_PASSWORD_REQUIRED",
    ClientId: CLIENT_ID,
    Session: session,
    ChallengeResponses: { USERNAME: email, NEW_PASSWORD: newPassword },
  });
  saveTokens(data.AuthenticationResult);
  return { ok: true };
}

export async function signUpPatient(email, password, name) {
  return patientCognito("SignUp", {
    ClientId: PATIENT_CLIENT_ID,
    Username: email.trim(),
    Password: password,
    UserAttributes: [
      { Name: "email", Value: email.trim() },
      ...(name ? [{ Name: "name", Value: name }] : []),
    ],
  });
}

export async function confirmPatientSignUp(email, code) {
  return patientCognito("ConfirmSignUp", {
    ClientId: PATIENT_CLIENT_ID,
    Username: email.trim(),
    ConfirmationCode: code.trim(),
  });
}

export async function signInPatient(email, password) {
  const data = await patientCognito("InitiateAuth", {
    AuthFlow: "USER_PASSWORD_AUTH",
    ClientId: PATIENT_CLIENT_ID,
    AuthParameters: { USERNAME: email, PASSWORD: password },
  });
  savePatientTokens(data.AuthenticationResult);
  return { ok: true };
}

function savePatientTokens(result, previousRefresh) {
  const tokens = {
    idToken: result.IdToken,
    expiresAt: Date.now() + result.ExpiresIn * 1000,
    refreshToken: result.RefreshToken || previousRefresh,
  };
  sessionStorage.setItem(PATIENT_KEY, JSON.stringify(tokens));
  notify();
}

function readPatientTokens() {
  try {
    return JSON.parse(sessionStorage.getItem(PATIENT_KEY));
  } catch (e) {
    return null;
  }
}

export function getPatientSession() {
  const tokens = readPatientTokens();
  if (!tokens) return null;
  try {
    const claims = decode(tokens.idToken);
    return {
      id: claims.sub,
      email: claims.email,
      name: claims.name || "",
    };
  } catch (e) {
    return null;
  }
}

export async function getPatientIdToken() {
  const tokens = readPatientTokens();
  if (!tokens) return null;
  if (tokens.expiresAt - Date.now() > 60000) return tokens.idToken;
  try {
    const data = await patientCognito("InitiateAuth", {
      AuthFlow: "REFRESH_TOKEN_AUTH",
      ClientId: PATIENT_CLIENT_ID,
      AuthParameters: { REFRESH_TOKEN: tokens.refreshToken },
    });
    savePatientTokens(data.AuthenticationResult, tokens.refreshToken);
    return data.AuthenticationResult.IdToken;
  } catch (e) {
    signOutPatient();
    return null;
  }
}

export function signOutPatient() {
  sessionStorage.removeItem(PATIENT_KEY);
  notify();
}

export function signOut() {
  sessionStorage.removeItem(KEY);
  notify();
}

export function getSession() {
  const tokens = readTokens();
  if (!tokens) return null;
  try {
    const claims = decode(tokens.idToken);
    return {
      id: claims.sub,
      email: claims.email,
      name: claims.name || [claims.given_name, claims.family_name].filter(Boolean).join(" "),
      groups: claims["cognito:groups"] || [],
    };
  } catch (e) {
    return null;
  }
}

// Valid ID token, refreshing it if it expires within 60s. null = must sign in.
export async function getIdToken() {
  const tokens = readTokens();
  if (!tokens) return null;
  if (tokens.expiresAt - Date.now() > 60000) return tokens.idToken;
  try {
    const data = await cognito("InitiateAuth", {
      AuthFlow: "REFRESH_TOKEN_AUTH",
      ClientId: CLIENT_ID,
      AuthParameters: { REFRESH_TOKEN: tokens.refreshToken },
    });
    saveTokens(data.AuthenticationResult, tokens.refreshToken);
    return data.AuthenticationResult.IdToken;
  } catch (e) {
    signOut();
    return null;
  }
}

// SUPERVISOR may do everything, same rule as the API
export function hasRole(groups, roles) {
  return groups.includes("SUPERVISOR") || groups.some((g) => roles.includes(g));
}
