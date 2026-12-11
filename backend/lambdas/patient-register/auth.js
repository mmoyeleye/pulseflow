function getClaims(event) {
  return (event.requestContext && event.requestContext.authorizer && event.requestContext.authorizer.claims) || null;
}

function parseGroups(raw) {
  if (!raw) return [];
  if (Array.isArray(raw)) return raw;
  return String(raw).replace(/^\[|\]$/g, "").split(/[\s,]+/).filter(Boolean);
}

function getActor(event) {
  const claims = getClaims(event);
  if (!claims || !claims.sub) return null;
  return { id: claims.sub, email: claims.email || null, groups: parseGroups(claims["cognito:groups"]) };
}

function authorize(event, allowedRoles, respond) {
  const actor = getActor(event);
  if (!actor) return { error: respond(401, { error: "UNAUTHENTICATED", message: "Sign in required" }) };
  const allowed = actor.groups.includes("SUPERVISOR") || actor.groups.some((g) => allowedRoles.includes(g));
  if (!allowed) return { error: respond(403, { error: "FORBIDDEN", message: "Your role cannot perform this action" }) };
  return { actor };
}

module.exports = { authorize, getActor, getClaims };
