// Keep fonts and QR generation on our own origin, including during local tests.
import { copyFile, mkdir } from "node:fs/promises";

const dir = "public/booth/vendor";
await mkdir(dir, { recursive: true });
for (const font of ["dm-sans", "bricolage-grotesque"]) {
  const source = `node_modules/@fontsource-variable/${font}`;
  await copyFile(`${source}/files/${font}-latin-wght-normal.woff2`, `${dir}/${font}.woff2`);
  await copyFile(`${source}/LICENSE`, `${dir}/${font}-LICENSE.txt`);
}
await copyFile("node_modules/uqr/dist/index.mjs", `${dir}/qr.js`);
await copyFile("node_modules/uqr/LICENSE", `${dir}/qr-LICENSE.txt`);
