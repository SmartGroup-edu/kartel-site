// bus 184 § A 7 / B: the app and notification icons are the family crest on its own dark ground (R0 rule, mockup v2:
// «never the letter K»). Generates, from public/crest.jpeg (900 × 1000):
//   crest-icon-192.png, crest-icon-512.png  — manifest «any»: the crest, square crop of its own ground;
//   crest-icon-maskable-512.png             — manifest «maskable»: the crest inside the 80 % safe zone, on the ground colour;
//   crest-apple-touch-180.png               — iOS home screen (opaque, square; iOS rounds the corners itself); the same
//                                             file as app/[lang]/family/apple-icon.png, because the root app/apple-icon.tsx
//                                             (the public site's «K») is file-based metadata and wins over a metadata object;
//                                             a file in the family segment wins for the cabinet only;
//   crest-mark-64.png                       — the in-app header mark (32 px at 2×), the cabinet shell's logo;
//   crest-badge-96.png                      — notification badge (Android draws it as a mask: white + alpha from the
//                                             crest's bright gold and silver, so the crest's outline survives at 24 dp).
// Run after changing the crest:  node scripts/gen-crest-icons.mjs   (sharp comes with next; the PNGs are committed).
import sharp from "sharp";
import { fileURLToPath } from "node:url";

const pub = (f) => fileURLToPath(new URL(`../public/${f}`, import.meta.url));
const SRC = pub("crest.jpeg");
const GROUND = { r: 0x12, g: 0x11, b: 0x10, alpha: 1 }; // the crest's own dark ground (mockup --crest fallback #121110)
// The square around the crest: the full width, centred a little above the middle (the scroll sits low).
const SQUARE = { left: 0, top: 40, width: 900, height: 900 };

const square = () => sharp(SRC).extract(SQUARE);
const png = (s) => s.png({ compressionLevel: 9, palette: false });

async function main() {
  const meta = await sharp(SRC).metadata();
  if (meta.width !== 900 || meta.height !== 1000) throw new Error(`crest.jpeg is ${meta.width}×${meta.height}; update SQUARE for the new crop`);
  for (const n of [192, 512]) await png(square().resize(n, n, { kernel: "lanczos3" })).toFile(pub(`crest-icon-${n}.png`));
  await png(square().resize(64, 64, { kernel: "lanczos3" })).toFile(pub("crest-mark-64.png"));
  await png(square().resize(180, 180, { kernel: "lanczos3" }).flatten({ background: GROUND })).toFile(pub("crest-apple-touch-180.png"));
  await png(square().resize(180, 180, { kernel: "lanczos3" }).flatten({ background: GROUND })).toFile(fileURLToPath(new URL("../app/[lang]/family/apple-icon.png", import.meta.url)));
  // maskable: the whole crest within the inner 80 % circle (W3C safe zone) — 400 px of 512, centred, ground around it
  const inner = await square().resize(400, 400, { kernel: "lanczos3" }).toBuffer();
  await png(sharp({ create: { width: 512, height: 512, channels: 4, background: GROUND } }).composite([{ input: inner, left: 56, top: 56 }]).flatten({ background: GROUND }).removeAlpha()).toFile(pub("crest-icon-maskable-512.png"));
  // badge: white, alpha = the crest's luminance pushed up (gold and silver opaque, the dark ground transparent)
  const lum = await square().resize(96, 96, { kernel: "lanczos3" }).greyscale().linear(2.2, -110).raw().toBuffer();
  const white = Buffer.alloc(96 * 96 * 4);
  for (let i = 0; i < 96 * 96; i++) { white[i * 4] = 255; white[i * 4 + 1] = 255; white[i * 4 + 2] = 255; white[i * 4 + 3] = lum[i]; }
  await png(sharp(white, { raw: { width: 96, height: 96, channels: 4 } })).toFile(pub("crest-badge-96.png"));
  console.log("crest icons written: 192, 512, maskable 512, apple-touch 180, mark 64, badge 96");
}
await main();
