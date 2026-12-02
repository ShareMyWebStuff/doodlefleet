import { createHash } from "node:crypto";
import sharp from "sharp";
import type { MockupOpening } from "../../lib/mockups/geometry";

export const mockupSha = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
export async function mockupPixel(bytes: Buffer, x: number, y: number) {
  return [...await sharp(bytes).ensureAlpha().extract({ left: x, top: y, width: 1, height: 1 }).raw().toBuffer()];
}
export function opening(id: string, name: string, corners: MockupOpening["corners"], extra: Partial<MockupOpening> = {}): MockupOpening {
  return { id, name, corners, ratio: { family: "4:5", orientation: "portrait", overridden: false }, crop: { x: 0.5, y: 0.5 }, placement: { kind: "sample", orientation: "portrait" }, ...extra };
}
export function hallwayOpenings(versionId?: string): MockupOpening[] {
  return [
    opening("11111111-1111-4111-8111-111111111111", "T-Rex portrait", [{ x: 100, y: 80 }, { x: 310, y: 110 }, { x: 280, y: 500 }, { x: 80, y: 460 }], { ratio: { family: "2:3", orientation: "portrait", overridden: true }, ...(versionId ? { placement: { kind: "artwork", versionId } } : {}) }),
    opening("22222222-2222-4222-8222-222222222222", "Landscape print", [{ x: 400, y: 100 }, { x: 750, y: 80 }, { x: 770, y: 300 }, { x: 420, y: 320 }], { ratio: { family: "3:4", orientation: "landscape", overridden: true }, placement: { kind: "sample", orientation: "landscape" } }),
    opening("33333333-3333-4333-8333-333333333333", "Small portrait", [{ x: 800, y: 350 }, { x: 950, y: 350 }, { x: 950, y: 550 }, { x: 800, y: 550 }]),
  ];
}
export async function hallwayPhoto() { return sharp({ create: { width: 1000, height: 600, channels: 3, background: { r: 220, g: 220, b: 220 } } }).png().toBuffer(); }
export async function hallwayOverlay() {
  return sharp({ create: { width: 1000, height: 600, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).composite([{ input: { create: { width: 1000, height: 20, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0.5 } } }, left: 0, top: 190 }]).png().toBuffer();
}
export async function mockupTrexMaster() {
  return sharp(Buffer.from('<svg width="300" height="300" xmlns="http://www.w3.org/2000/svg"><rect width="300" height="300" fill="#00ff00"/><rect width="50" height="300" fill="#ff0000"/><rect x="250" width="50" height="300" fill="#ff0000"/><rect x="230" width="20" height="300" fill="#0000ff"/><rect x="100" y="100" width="100" height="100" fill="#00ff00"/></svg>')).png().toBuffer();
}
