import { createHash } from "node:crypto";
import sharp from "sharp";

export const printHash = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
export async function edgeMarkedMaster() {
  // The red/magenta outer 600px bands must be removed by a centred 2:3 crop;
  // green/blue markers start exactly at the retained source cut edges.
  const drawing = `<svg width="7200" height="9000" xmlns="http://www.w3.org/2000/svg">
    <rect width="7200" height="9000" fill="white"/>
    <rect width="600" height="9000" fill="#ff0000"/>
    <rect x="600" width="200" height="9000" fill="#00ff00"/>
    <rect x="6400" width="200" height="9000" fill="#0000ff"/>
    <rect x="6600" width="600" height="9000" fill="#ff00ff"/>
    <rect x="800" y="0" width="5600" height="100" fill="#ffff00"/>
    <rect x="800" y="8900" width="5600" height="100" fill="#00ffff"/>
    <path d="M3000 5600V3900L3700 3200H4700V4100H3900V4600H4500V5100H3700V5800H3200V5600Z" fill="#c78358"/>
  </svg>`;
  return sharp(Buffer.from(drawing), { limitInputPixels: 100_000_000 }).png().toBuffer();
}
export async function printPixel(bytes: Buffer, x: number, y: number) {
  const { data } = await sharp(bytes).ensureAlpha().extract({ left: x, top: y, width: 1, height: 1 }).raw().toBuffer({ resolveWithObject: true });
  return [...data];
}
