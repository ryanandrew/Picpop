import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import worker from "../src/worker.js";

const base = "https://www.radicalachievement.com/booth/api/";
function booth() {
  let invite;
  const images = new Map();
  const env = {
    DISPLAY_KEY: randomBytes(32).toString("base64url"),
    PHOTOS: {
      async get(key) {
        if (key === "access/current-invite" && invite) return { text: async () => invite };
        return images.get(key) || null;
      },
      async put(key, value, opts) {
        if (key.startsWith("photos/")) {
          images.set(key, { key, body: value, ...opts });
          return {};
        }
        assert.equal(key, "access/current-invite");
        if (invite && opts?.onlyIf) return null;
        invite = value;
        return {};
      },
      async list() { return { objects: [...images.values()] }; }
    }
  };
  async function send(path, { token, cookie, method = "POST", headers = {}, body } = {}) {
    if (token) headers.Authorization = "Bearer " + token;
    if (cookie) headers.Cookie = cookie;
    const request = new Request(base + path, { method, headers, body });
    if (body) request.headers.set("Content-Length", String((await request.clone().arrayBuffer()).byteLength));
    return worker.fetch(request, env);
  }
  return { env, send };
}

function readCookie(response) {
  const value = response.headers.get("Set-Cookie");
  assert.match(value, /Secure; HttpOnly; SameSite=Strict; Path=\/booth\/api\//);
  return value.split(";")[0];
}

test("guests can submit but cannot list images, read a photo, or get display rights", async () => {
  const { env, send } = booth();
  const screen = await send("display", { token: env.DISPLAY_KEY });
  const host = readCookie(screen);
  const { invite } = await screen.json();
  assert.match(invite, /^[a-zA-Z0-9_-]{43}$/);
  assert.notEqual(invite, env.DISPLAY_KEY);
  const guest = await send("guest", { token: invite });
  const cookie = readCookie(guest);
  assert.deepEqual(await guest.json(), { ok: true });
  assert.ok(!host.includes(env.DISPLAY_KEY) && !cookie.includes(invite));
  const body = new FormData();
  const bytes = Uint8Array.of(255, 216, 255, 224, 255, 217);
  body.set("photo", new File([bytes], "upload.jpg", { type: "image/jpeg" }));
  body.set("name", "Sam");
  body.set("caption", "Hi");
  const upload = await send("photos", { cookie, body });
  assert.equal(upload.status, 201);
  const { id } = await upload.json();
  const list = await send("photos", { method: "GET", cookie: host });
  assert.deepEqual(await list.json(), [{ id, name: "Sam", caption: "Hi" }]);
  const photo = await send("photos/" + id, { method: "GET", cookie: host });
  assert.deepEqual(new Uint8Array(await photo.arrayBuffer()), bytes);
  assert.equal((await send("photos", { method: "GET", cookie })).status, 403);
  assert.equal((await send("photos/" + id, { method: "GET", cookie })).status, 403);
  assert.equal((await send("display", { token: invite })).status, 403);
  assert.equal((await send("rotate", { cookie })).status, 403);
});

test("sessions reject tampering, wrong roles and expired signatures", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: 1800000000000 });
  const { env, send } = booth();
  const display = await send("display", { token: env.DISPLAY_KEY });
  const host = readCookie(display);
  const guest = readCookie(await send("guest", { token: (await display.json()).invite }));
  assert.equal((await send("guest", { cookie: guest })).status, 200);
  assert.equal((await send("display", { cookie: guest.replace("guest", "display") })).status, 403);
  assert.equal((await send("display", { cookie: host.replace(/=\d+/, "=1900000000") })).status, 403);
  t.mock.timers.tick(12 * 60 * 60 * 1000);
  assert.equal((await send("display", { cookie: host })).status, 403);
  assert.equal((await send("guest", { cookie: guest })).status, 403);
});

test("rotating the invite revokes old links and active guest sessions", async () => {
  const { env, send } = booth();
  const screen = await send("display", { token: env.DISPLAY_KEY });
  const host = readCookie(screen);
  const original = (await screen.json()).invite;
  const cookie = readCookie(await send("guest", { token: original }));
  const rotated = await send("rotate", { cookie: host });
  const updated = (await rotated.json()).invite;
  assert.notEqual(original, updated);
  assert.equal((await send("photos", { cookie })).status, 403);
  assert.equal((await send("guest", { token: original })).status, 403);
  assert.equal((await send("guest", { token: updated })).status, 200);
  assert.equal((await (await send("display", { cookie: host })).json()).invite, updated);
});

test("missing keys, cross-origin requests and rate-limited attempts fail closed", async () => {
  const { env, send } = booth();
  assert.equal((await send("guest")).status, 403);
  assert.equal((await send("photos")).status, 403);
  assert.equal((await send("display", { token: "short" })).status, 403);
  assert.equal((await send("display", { token: env.DISPLAY_KEY, headers: { Origin: "https://other.example" } })).status, 403);
  env.LIMITER = { async limit() { return { success: false }; } };
  assert.equal((await send("guest", { headers: { "CF-Connecting-IP": "192.0.2.1" } })).status, 429);
  delete env.DISPLAY_KEY;
  assert.equal((await send("photos", { method: "GET" })).status, 503);
});
