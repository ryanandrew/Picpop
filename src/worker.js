import { isDisplay, isGuest, isLocalDemo, json, rotateInvite, session } from "./access.js";

const collection = "/booth/api/photos";
const prefix = "photos/";
const maxBytes = 4 * 1024 * 1024;

async function listPhotos(bucket) {
  const photos = [];
  let cursor;
  do {
    const page = await bucket.list({ prefix, cursor, include: ["customMetadata"] });
    for (const { key, customMetadata } of page.objects) {
      photos.push({ id: key.slice(prefix.length), ...customMetadata });
    }
    // R2 may fill a page before 1,000 objects when custom metadata is included.
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
  return json(photos);
}

async function upload(request, bucket) {
  const length = Number(request.headers.get("Content-Length"));
  if (!length) return json({ error: "Missing upload size." }, 411);
  if (length > maxBytes + 8192) return json({ error: "This photo is too large." }, 413);

  const form = await request.formData().catch(() => null);
  const photo = form?.get("photo");
  const name = form?.get("name") ?? "";
  const caption = form?.get("caption") ?? "";
  if (typeof name !== "string" || name.length > 40 ||
      typeof caption !== "string" || caption.length > 120) {
    return json({ error: "Use up to 40 characters for your name and 120 for your caption." }, 400);
  }
  if (!(photo instanceof File) || photo.type !== "image/jpeg" || photo.size > maxBytes) {
    return json({ error: "Please choose a different photo." }, 400);
  }

  const bytes = new Uint8Array(await photo.arrayBuffer());
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff ||
      bytes.at(-2) !== 0xff || bytes.at(-1) !== 0xd9) {
    return json({ error: "Invalid JPEG file." }, 400);
  }

  // R2 lists keys in lexical order. The timestamp keeps the feed chronological.
  const id = `${Date.now()}-${crypto.randomUUID()}.jpg`;
  await bucket.put(prefix + id, bytes, {
    httpMetadata: { contentType: "image/jpeg" },
    customMetadata: { name: name.trim(), caption: caption.trim() }
  });
  return json({ id }, 201);
}

async function getPhoto(bucket, id) {
  if (!/^\d{13}-[0-9a-f-]{36}\.jpg$/.test(id)) return new Response(null, { status: 404 });
  const photo = await bucket.get(prefix + id);
  if (!photo) return new Response(null, { status: 404 });
  return new Response(photo.body, {
    headers: {
      "Content-Type": "image/jpeg",
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff"
    }
  });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const { pathname } = url;
    try {
      const productionHost = url.hostname === "www.radicalachievement.com" ||
        url.hostname === "radicalachievement.com" || url.hostname.endsWith(".workers.dev");
      if (url.protocol === "http:" && productionHost) {
        url.protocol = "https:";
        if (pathname === "/booth") url.pathname = "/booth/";
        return Response.redirect(url, 308);
      }
      if (pathname === "/" || pathname === "/booth") {
        return new Response(null, { status: 302, headers: { Location: "/booth/" } });
      }
      if (!pathname.startsWith("/booth/api/")) return env.ASSETS.fetch(request);

      const post = request.method === "POST";
      if (post) {
        const origin = request.headers.get("Origin");
        if ((origin && origin !== url.origin) || request.headers.get("Sec-Fetch-Site") === "cross-site") {
          return json({ error: "Use the original booth page." }, 403);
        }
        const ip = request.headers.get("CF-Connecting-IP");
        if (ip && env.LIMITER) {
          const key = (pathname === collection ? "upload:" : "session:") + ip;
          const { success } = await env.LIMITER.limit({ key });
          if (!success) return json({ error: "Too many requests. Try again in a minute." }, 429);
        }
      }
      if (!env.DISPLAY_KEY && !isLocalDemo(env)) return json({ error: "Booth is closed." }, 503);
      if (post && pathname === "/booth/api/guest") return await session(request, env, "guest");
      if (post && pathname === "/booth/api/display") return await session(request, env, "display");
      if (post && pathname === "/booth/api/rotate") return await rotateInvite(request, env);
      if (request.method === "GET" && !isDisplay(request, env)) {
        return json({ error: "Display access required." }, 403);
      }
      if (pathname === collection) {
        if (request.method === "GET") return await listPhotos(env.PHOTOS);
        if (post) {
          if (!await isGuest(request, env)) return json({ error: "Scan the current QR code to upload." }, 403);
          return await upload(request, env.PHOTOS);
        }
        return new Response(null, { status: 405, headers: { Allow: "GET, POST" } });
      }
      if (pathname.startsWith(collection + "/") && request.method === "GET") {
        return await getPhoto(env.PHOTOS, pathname.slice(collection.length + 1));
      }
      return new Response("Not found", { status: 404 });
    } catch (error) {
      console.error("Photo storage failed", error);
      return json({ error: "Photo storage is unavailable. Please try again." }, 503);
    }
  }
};
