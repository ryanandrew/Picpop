# Picpop

A pop-up photo booth for one shared, live slideshow. Guests scan a QR code, pick a photo and optionally add a name and caption. The screen starts automatically when the first photo arrives.

## Run an event

1. Open the **private display link** on the laptop or TV. Keep the complete link in a password manager. The browser removes the secret from the address bar as the page opens.
2. Guests scan the on-screen QR or use its full invitation link. The [booth page](https://www.radicalachievement.com/booth/) by itself prompts for a scan. No account or password entry is required. An invitation allows uploads only.
3. Use **Slideshow settings** to change the speed, shuffle, hide the QR on photos or **Replace QR code**. Replacement invalidates all prior guest links and sessions. Refresh other screens and replace printed copies. You can copy the new link from **Add a photo** on the display.

The current QR can be photographed or forwarded. Anyone who has it can submit a photo and caption directly to the screen. Replace it after the event. Sessions expire after 12 hours, while both original links remain valid until their respective keys are replaced.

There is one album with no moderation or automatic deletion. To remove a picture, delete its object under `photos/` in the private R2 bucket. For a new event, replace the QR and archive or remove previous pictures separately. Replacing the QR keeps the album.

## Try it on a laptop

Use Node.js 22.19 or newer. Wrangler runs the Worker and emulates Cloudflare R2 locally without a Cloudflare login. The development command enables an open demo with `LOCAL_DEMO=true` for trusted local testing. Never deploy this variable.

```sh
npm ci
npm run dev
```

Open [the slideshow](http://localhost:8787/booth/display) in one window and [the upload form](http://localhost:8787/booth/) in another. Submit a photo and leave the slideshow open. It checks for uploads every five seconds. New arrivals take the next available turns before the regular rotation resumes.

Move the pointer or tap the display to reveal the controls. Choose 3–30 seconds per photo, turn shuffle on or off, hide the QR code, pause playback, advance or go fullscreen. Settings stay in that display's browser.

## Try a phone on the same Wi-Fi

1. Connect the laptop and phone to a trusted network that allows devices to reach each other.
2. Start the server with `npm run dev -- --ip 0.0.0.0 --port 8787`.
3. **Open the display using the laptop's Wi-Fi address**, for example `http://192.168.1.20:8787/booth/display`. Replace the example IP with yours. The QR code uses the address in the display browser, so a `localhost` code would point back to the phone.
4. Scan the QR code with the phone. Upload two photos, try a caption, and change the slide timing on the laptop.

Local photos persist in the ignored `.wrangler/` directory. To start with a fresh album, use a new directory such as `npm run dev -- --persist-to .wrangler/second-test`.

## How it works

- **Browser** · The form accepts photos up to 20 MiB. It resizes the long edge to at most 1,920 pixels and exports a JPEG without the original EXIF metadata. Use JPEG, PNG or WebP. HEIC/HEIF requires browser decoding support.
- **Worker** · `POST /booth/api/photos` accepts the converted JPEG (up to 4 MiB) and optional name (40 characters) and caption (120 characters). Each R2 object stores its own text in custom metadata.
- **Display** · `GET /booth/api/photos` lists metadata in upload order. The browser downloads each image from `GET /booth/api/photos/{id}` as needed. The playlist and slideshow controls run on the display device.
- **Assets** · Static files live under `public/booth/`. The build copies local fonts, the QR library and their licenses from npm. The decorative example photos never enter the live album.

## Cloudflare

`npm test` runs the Worker and playlist tests. `npm run build` performs a Wrangler deployment dry run.

The `picpop` Worker and private `picpop-photos` bucket run in the owner's Cloudflare account. On both `radicalachievement.com` and `www.radicalachievement.com`, Cloudflare routes `/booth` and `/booth/*` directly to Picpop. The routes in `wrangler.jsonc` cover the upload page, slideshow, assets and API. The main website handles all other paths. Both hostnames must remain proxied by Cloudflare.

For routine releases, run `npm ci`, `npx wrangler login`, `npx wrangler whoami`, `npm test`, `npm run build` and `npm run deploy`. Verify the target account before deploying. Wrangler preserves the existing Worker secret and applies the four path routes. The main website needs no forwarding code. After a hosting change, check both domains. The pages at `/booth/` and `/booth/display` should load, and an anonymous request to `/booth/api/photos` should return HTTP 403.

### First deployment in a new account

For a different domain, update the routes in `wrangler.jsonc` and the HTTPS host check in `src/worker.js`. Create the bucket once with `npx wrangler r2 bucket create picpop-photos`. To set up the display, generate a fresh 32-byte key and pass it as a Worker secret. Run the following in a private checkout. The generated links and keys must stay out of Git, logs and public assets.

```sh
node --input-type=module <<'JS'
import { randomBytes } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
mkdirSync(".wrangler", { recursive: true });
const DISPLAY_KEY = randomBytes(32).toString("base64url");
writeFileSync(".wrangler/display-secret.json", JSON.stringify({ DISPLAY_KEY }), { flag: "wx", mode: 0o600 });
JS
npm run deploy -- --secrets-file .wrangler/display-secret.json
```

Append a `#` and the value of `DISPLAY_KEY` to the HTTPS display address ending in `/booth/display`. Save the full link privately. Remove the temporary secrets file once the link is stored. Repeating this procedure with a fresh key revokes old display links and sessions. Replace the guest QR separately if the display key was exposed.

### Access controls

- The display and guest URLs have independent random 256-bit keys. The display initializes the guest key in `access/current-invite` in R2. Only the display can read or replace it.
- A browser exchanges its fragment once through an HTTPS authorization header. The Worker issues a signed, role-specific, HTTP-only cookie limited to `/booth/api/`. Each upload checks the current invite. Each read checks display access. Production APIs close if the display key is missing.
- The Worker rate-limits sessions and uploads separately to 120 attempts per minute per connecting IP per Cloudflare location. Guests on a shared network or behind a forwarder can share a limit. The 256-bit keys provide the primary protection against guessing.
- Upload checks cover size, media type and basic JPEG markers. The Worker does not decode the image or moderate content. Use the QR with guests you trust.
