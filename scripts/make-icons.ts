// One-off: crop icon-master squircle and emit all PWA icon sizes
import sharp from "sharp";

const master = "/home/z/my-project/public/assets/icon-master.png";
const outDir = "/home/z/my-project/public/icons";

async function main() {
  // Crop the glass squircle (center ~510,522, ~724px) then treat as full-bleed square
  const cropped = await sharp(master)
    .extract({ left: 148, top: 160, width: 724, height: 724 })
    .toBuffer();

  const jobs: [string, number][] = [
    [`${outDir}/icon-1024.png`, 1024],
    [`${outDir}/icon-512.png`, 512],
    [`${outDir}/icon-192.png`, 192],
    [`${outDir}/apple-touch-icon.png`, 180],
    [`${outDir}/favicon-32.png`, 32],
  ];

  for (const [file, size] of jobs) {
    await sharp(cropped).resize(size, size).png().toFile(file);
    console.log(`✓ ${file} (${size}x${size})`);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
