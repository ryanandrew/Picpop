import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

const inviteObject = "access/current-invite";
const keyFormat = /^[A-Za-z0-9_-]{43}$/;
const encoder = new TextEncoder();
const lifetime = 12 * 60 * 60;

export function json(data, status = 200) {
  return Response.json(data, { status, headers: { "Cache-Control": "private, no-store" } });
}

function matches(value, expected) {
  return keyFormat.test(value) && keyFormat.test(expected) &&
    timingSafeEqual(encoder.encode(value), encoder.encode(expected));
}

function cookie(request, role) {
  const prefix = "__Secure-picpop-" + role + "=";
  const entries = (request.headers.get("Cookie") || "").split(";").map(value => value.trim());
  return entries.find(entry => entry.startsWith(prefix))?.slice(prefix.length);
}

// Sessions expire on the server too. No long-lived link key is stored in a cookie.
function sign(key, role, expires) {
  return createHmac("sha256", key).update(role + ":" + expires).digest("base64url");
}

function validCookie(value, role, key) {
  const match = value?.match(/^(\d{10})\.([A-Za-z0-9_-]{43})$/);
  return !!match && keyFormat.test(key) && Number(match[1]) * 1000 > Date.now() &&
    matches(match[2], sign(key, role, match[1]));
}

async function invite(bucket, create = false) {
  const existing = await bucket.get(inviteObject);
  if (existing) return existing.text();
  if (!create) return null;
  // If two screens are opened together, only the first initializes the invite.
  const key = randomBytes(32).toString("base64url");
  const created = await bucket.put(inviteObject, key, { onlyIf: { etagDoesNotMatch: "*" } });
  return created ? key : (await bucket.get(inviteObject)).text();
}

export function isLocalDemo(env) {
  return env.LOCAL_DEMO === "true" && !env.DISPLAY_KEY;
}

export function isDisplay(request, env) {
  return isLocalDemo(env) || validCookie(cookie(request, "display"), "display", env.DISPLAY_KEY);
}

export async function isGuest(request, env) {
  if (isLocalDemo(env)) return true;
  const value = cookie(request, "guest");
  return !!value && validCookie(value, "guest", await invite(env.PHOTOS));
}

export async function session(request, env, role) {
  if (isLocalDemo(env)) return json({ demo: true });
  const authorization = request.headers.get("Authorization");
  const key = authorization?.match(/^Bearer ([A-Za-z0-9_-]{43})$/)?.[1];
  const display = role === "display";
  const valid = authorization === null
    ? (display ? isDisplay(request, env) : await isGuest(request, env))
    : !!key && matches(key, display ? env.DISPLAY_KEY : await invite(env.PHOTOS));
  if (!valid) return json({ error: display ? "Open your private display link." : "Scan the current QR code." }, 403);

  const response = json(display ? { invite: await invite(env.PHOTOS, true) } : { ok: true });
  if (key) {
    const expires = Math.floor(Date.now() / 1000) + lifetime;
    const value = expires + "." + sign(key, role, expires);
    response.headers.set("Set-Cookie",
      `__Secure-picpop-${role}=${value}; Secure; HttpOnly; SameSite=Strict; Path=/booth/api/; Max-Age=${lifetime}`);
  }
  return response;
}

export async function rotateInvite(request, env) {
  if (!isDisplay(request, env) || isLocalDemo(env)) return json({ error: "Display access required." }, 403);
  const key = randomBytes(32).toString("base64url");
  await env.PHOTOS.put(inviteObject, key);
  return json({ invite: key });
}
