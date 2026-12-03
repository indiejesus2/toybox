// Generates the app icons. Run: npx tsx scripts/make-icons.ts
import sharp from "sharp";
import { mkdir, writeFile } from "node:fs/promises";

const BG = "#78350f"; // amber-900
const CREAM = "#fffbeb"; // amber-50
const SHADE = "#fde68a"; // amber-200, for the lid's underside

// A toy box with a raised, slightly offset lid and a heart on the front.
// Drawn on a 512 grid; the mark stays inside the central 80%.
const mark = `
  <rect x="136" y="258" width="240" height="140" rx="14" fill="${CREAM}"/>
  <rect x="136" y="258" width="240" height="14" fill="${SHADE}"/>
  <rect x="116" y="190" width="272" height="56" rx="14" fill="${CREAM}" transform="rotate(-4 256 218)"/>
  <path d="M256 366 C 214 338 214 300 238 300 C 248 300 254 306 256 312 C 258 306 264 300 274 300 C 298 300 298 338 256 366 Z" fill="${BG}"/>`;

const svg = (rounded: boolean) => `
<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
  <rect width="512" height="512" ${rounded ? 'rx="112"' : ""} fill="${BG}"/>
  ${mark}
</svg>`;

async function png(rounded: boolean, size: number, out: string) {
  await writeFile(
    out,
    await sharp(Buffer.from(svg(rounded))).resize(size, size).png().toBuffer(),
  );
  console.log("wrote", out);
}

async function main() {
  await mkdir("public/icons", { recursive: true });
  await png(true, 512, "src/app/icon.png");
  await png(false, 180, "src/app/apple-icon.png"); // iOS rounds it itself
  await png(true, 192, "public/icons/icon-192.png");
  await png(true, 512, "public/icons/icon-512.png");
  await png(false, 512, "public/icons/maskable-512.png");
}

main();
