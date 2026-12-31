# Picpop

A pop-up photo booth for one shared, live slideshow. Guests scan a QR code, pick a photo and optionally add a name and caption. The screen starts automatically when the first photo arrives.

## Try it on a laptop

Use Node.js 22.19 or newer. Wrangler runs the Worker and emulates Cloudflare R2 locally without a Cloudflare login.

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

For a hosted test, use a dedicated R2 bucket named `picpop-photos` or update the binding in `wrangler.jsonc`. Keep the bucket private. The Worker serves the photos. A route such as `www.radicalachievement.com/booth/*` can sit alongside an existing site on a proxied Cloudflare hostname. This repository does not configure DNS or a production route.

**For trusted testing only.** Anyone who reaches the booth can upload and read all photos and captions. There is one album, uploads go live without approval, and photos remain until removed from storage. Protect both pages and the API before inviting guests over the internet. Add upload abuse controls, server-side image decoding, moderation and a retention policy before running a public event.
