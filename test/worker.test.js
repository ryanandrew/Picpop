import { test } from "node:test";
import assert from "node:assert/strict";
import worker from "../src/worker.js";

const url = "https://example.org/booth/api/photos";

test("both booth hosts upgrade to HTTPS and serve the upload and display pages", async () => {
  const env = { ASSETS: { fetch: request => new Response(new URL(request.url).pathname) } };
  for (const host of ["radicalachievement.com", "www.radicalachievement.com"]) {
    for (const path of ["/booth", "/booth/", "/booth/display", "/booth/api/guest"]) {
      const redirect = await worker.fetch(new Request(`http://${host}${path}?a=1`), env);
      assert.equal(redirect.status, 308);
      assert.equal(redirect.headers.get("Location"),
        `https://${host}${path === "/booth" ? "/booth/" : path}?a=1`);
    }
    const root = await worker.fetch(new Request(`https://${host}/booth`), env);
    assert.equal(root.headers.get("Location"), "/booth/");
    for (const path of ["/booth/", "/booth/display", "/booth/upload.js"]) {
      const asset = await worker.fetch(new Request(`https://${host}${path}`), env);
      assert.equal(await asset.text(), path);
    }
  }
});

async function post(fields, bucket = {}) {
  const form = new FormData();
  for (const [key, value] of Object.entries(fields)) form.set(key, value);
  const request = new Request(url, { method: "POST", body: form });
  const body = await request.clone().arrayBuffer();
  request.headers.set("Content-Length", String(body.byteLength));
  return worker.fetch(request, { PHOTOS: bucket, LOCAL_DEMO: "true" });
}

test("invalid submissions do not reach storage", async () => {
  assert.equal((await post({})).status, 400);
  const photo = new File(["hello"], "fake.jpg", { type: "image/jpeg" });
  assert.equal((await post({ photo })).status, 400);
  assert.equal((await post({ caption: "a".repeat(121) })).status, 400);
  assert.equal((await post({ name: "a".repeat(41) })).status, 400);
  const large = new Request(url, { method: "POST", headers: { "Content-Length": "5000000" } });
  assert.equal((await worker.fetch(large, { LOCAL_DEMO: "true" })).status, 413);
});

test("the feed includes names and captions across R2 pages without listing other keys", async () => {
  const bucket = {
    async list({ prefix, cursor, include }) {
      assert.equal(prefix, "photos/");
      assert.deepEqual(include, ["customMetadata"]);
      const id = cursor ? "2.jpg" : "1.jpg";
      return {
        objects: [{ key: prefix + id, customMetadata: { name: "Sam", caption: "Hello" } }],
        truncated: !cursor,
        cursor: "second"
      };
    }
  };
  const response = await worker.fetch(new Request(url), { PHOTOS: bucket, LOCAL_DEMO: "true" });
  assert.equal(response.headers.get("Cache-Control"), "private, no-store");
  assert.deepEqual(await response.json(), [
    { id: "1.jpg", name: "Sam", caption: "Hello" },
    { id: "2.jpg", name: "Sam", caption: "Hello" }
  ]);
});

test("only the photo key format is served and uploads cannot overwrite a chosen ID", async () => {
  const response = await worker.fetch(new Request(url + "/other-file"), { LOCAL_DEMO: "true" });
  assert.equal(response.status, 404);
  const put = await worker.fetch(new Request(url, { method: "PUT" }), { LOCAL_DEMO: "true" });
  assert.equal(put.status, 405);
});
