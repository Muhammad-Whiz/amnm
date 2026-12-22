// ─── Generate the full AM&M PWA icon collection from brand/icon.svg ──────────
import sharp from "sharp";
import { mkdirSync } from "node:fs";

const SRC = "public/brand/icon.svg";
const OUT = "public/icons";
mkdirSync(OUT, { recursive: true });

const sizes: Array<[string, number, boolean]> = [
  ["icon-1024.png", 1024, false],
  ["icon-512.png", 512, false],
  ["icon-192.png", 192, false],
  ["apple-touch-icon.png", 180, true], // iOS: solid background, no transparency
  ["maskable-512.png", 512, false],
  ["favicon-32.png", 32, true],
];

for (const [name, size, opaque] of sizes) {
  // maskable icons need the mark inside the 80% safe zone
  const pad = name.startsWith("maskable") ? 0.78 : 0.92;
  const inner = Math.round(size * pad);
  const offset = Math.round((size - inner) / 2);

  let pipeline: sharp.Sharp;
  if (opaque) {
    // flatten onto the navy plate color for contexts without alpha (favicon, apple)
    pipeline = sharp(SRC)
      .resize(inner, inner)
      .flatten({ background: { r: 14, g: 35, b: 56 } });
  } else {
    pipeline = sharp(SRC).resize(inner, inner);
  }

  await pipeline
    .toBuffer()
    .then((buf) =>
      sharp({
        create: {
          width: size,
          height: size,
          channels: 4,
          background: opaque
            ? { r: 14, g: 35, b: 56, alpha: 1 }
            : { r: 0, g: 0, b: 0, alpha: 0 },
        },
      })
        .composite([{ input: buf, left: opaque ? 0 : offset, top: opaque ? 0 : offset }])
        .png()
        .toFile(`${OUT}/${name}`)
    );
  console.log(`✓ ${name} (${size}×${size}${opaque ? ", opaque" : ""})`);
}
console.log("AM&M icon collection generated.");
