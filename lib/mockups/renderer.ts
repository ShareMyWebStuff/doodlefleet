import "server-only";

import { createHash } from "node:crypto";
import sharp from "sharp";
import { ARTWORK_MAX_BYTES, ARTWORK_MAX_PIXELS } from "@/lib/artwork/config";
import { applyMockupHomography, computeMockupCrop, invertMockupHomography, normalizeMockupOpenings, pointInMockupOpening, transformSquareToQuad, type MockupOpening, type MockupOrientation, type MockupSize } from "@/lib/mockups/geometry";

export const MOCKUP_PREVIEW_MAX_EDGE = 1600;
export const MOCKUP_PREVIEW_MAX_BYTES = 16 * 1024 * 1024;
export const MOCKUP_MAX_INPUT_BYTES = 256 * 1024 * 1024;
export const MOCKUP_RENDERER_VERSION = `mockup-v1-sharp-${sharp.versions.sharp}-vips-${sharp.versions.vips}`;
export type MockupSourceMetadata = { contentType: "image/png" | "image/jpeg"; byteSize: number; width: number; height: number; sha256: string; hasAlpha: boolean; orientation: number };
export type MockupPreview = { bytes: Buffer; contentType: "image/png"; byteSize: number; width: number; height: number; sha256: string; hasAlpha: boolean };
export class MockupRenderError extends Error { constructor(message = "This room test could not be rendered. Check the image files and frame openings, then test again.") { super(message); this.name = "MockupRenderError"; } }
export class MockupBusyError extends MockupRenderError {
  readonly status = 503;
  constructor() { super("Another room test is running on this server. Wait for it to finish, then retry Test placement."); this.name = "MockupBusyError"; }
}
type MockupRenderInput = { base: Buffer; overlay?: Buffer | null; openings: MockupOpening[]; artworks?: Record<string, Buffer> };
export type PreparedMockupInput = { base: Buffer; overlay?: Buffer | null; openings: MockupOpening[]; papers: Record<string, Buffer> };
let previewActive = false;

function imageType(bytes: Buffer) {
  if (!Buffer.isBuffer(bytes) || bytes.length < 3 || bytes.length > ARTWORK_MAX_BYTES) throw new MockupRenderError("Choose a complete PNG or JPEG within the 100 MiB source limit.");
  if (bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return "image/png" as const;
  if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return "image/jpeg" as const;
  throw new MockupRenderError("The stored file is not a valid PNG or JPEG image.");
}
function input(bytes: Buffer, maximumPixels = ARTWORK_MAX_PIXELS) { imageType(bytes); return sharp(bytes, { failOn: "warning", limitInputPixels: maximumPixels, limitInputChannels: 5, sequentialRead: true }).timeout({ seconds: 60 }); }
export async function inspectMockupSource(bytes: Buffer, kind: "base" | "overlay", baseDimensions?: MockupSize): Promise<MockupSourceMetadata> {
  const contentType = imageType(bytes);
  if (kind !== "base" && kind !== "overlay") throw new MockupRenderError("Choose a room photograph or transparent overlay.");
  if (kind === "overlay" && contentType !== "image/png") throw new MockupRenderError("Use a transparent PNG overlay, exported to the same oriented canvas as the room photograph.");
  try {
    const image = input(bytes); const metadata = await image.metadata();
    if (!metadata.width || !metadata.height || metadata.width * metadata.height > ARTWORK_MAX_PIXELS || !["png", "jpeg"].includes(metadata.format ?? "") || (metadata.pages ?? 1) !== 1) throw new MockupRenderError();
    const orientation = metadata.orientation ?? 1;
    const swap = [5, 6, 7, 8].includes(orientation); const width = swap ? metadata.height : metadata.width; const height = swap ? metadata.width : metadata.height;
    const stats = await image.stats();
    if (kind === "overlay" && (!metadata.hasAlpha || stats.isOpaque)) throw new MockupRenderError("The overlay is opaque. Export frame edges, glass or shadows as a PNG with transparent areas for the artwork.");
    if (kind === "overlay" && baseDimensions && (width !== baseDimensions.width || height !== baseDimensions.height)) throw new MockupRenderError(`The overlay is ${width} × ${height} after orientation; the room is ${baseDimensions.width} × ${baseDimensions.height}. Re-export the overlay on the room's oriented canvas, with the same dimensions and no padding.`);
    return { contentType, byteSize: bytes.length, width, height, sha256: createHash("sha256").update(bytes).digest("hex"), hasAlpha: metadata.hasAlpha === true, orientation };
  } catch (error) { if (error instanceof MockupRenderError) throw error; throw new MockupRenderError("The source image could not be fully decoded. Re-export a complete PNG or JPEG, up to 100 MiB and 100 million pixels."); }
}

export const MOCKUP_SAMPLE_EDGE_COLORS = { top: [230, 35, 35, 255], right: [20, 190, 60, 255], bottom: [35, 75, 235, 255], left: [245, 205, 25, 255] } as const;
export const MOCKUP_SAMPLE_CORNER_COLORS = { TL: [220, 30, 190, 255], TR: [20, 205, 220, 255], BR: [245, 125, 20, 255], BL: [130, 65, 220, 255] } as const;
export function mockupSampleSize(orientation: MockupOrientation) { return orientation === "portrait" ? { width: 600, height: 900 } : { width: 900, height: 600 }; }
// Tiny pixel glyphs avoid platform fonts and preserve exact fixture bytes.
const glyphs: Record<string, string[]> = {
  T: ["11111", "00100", "00100", "00100", "00100", "00100", "00100"],
  L: ["10000", "10000", "10000", "10000", "10000", "10000", "11111"],
  R: ["11110", "10001", "10001", "11110", "10100", "10010", "10001"],
  B: ["11110", "10001", "10001", "11110", "10001", "10001", "11110"],
};
export async function createMockupSample(orientation: MockupOrientation): Promise<Buffer> {
  if (orientation !== "portrait" && orientation !== "landscape") throw new MockupRenderError("Choose a portrait or landscape test sample.");
  const { width, height } = mockupSampleSize(orientation); const bytes = Buffer.alloc(width * height * 4);
  function rectangle(left: number, top: number, rectangleWidth: number, rectangleHeight: number, color: readonly number[]) {
    for (let y = Math.max(0, top); y < Math.min(height, top + rectangleHeight); y++) for (let x = Math.max(0, left); x < Math.min(width, left + rectangleWidth); x++) { const offset = (y * width + x) * 4; for (let channel = 0; channel < 4; channel++) bytes[offset + channel] = color[channel]; }
  }
  rectangle(0, 0, width, height, [245, 240, 225, 255]);
  rectangle(0, 0, width, 30, MOCKUP_SAMPLE_EDGE_COLORS.top); rectangle(width - 30, 0, 30, height, MOCKUP_SAMPLE_EDGE_COLORS.right);
  rectangle(0, height - 30, width, 30, MOCKUP_SAMPLE_EDGE_COLORS.bottom); rectangle(0, 0, 30, height, MOCKUP_SAMPLE_EDGE_COLORS.left);
  rectangle(Math.round(width / 2) - 5, 60, 10, height - 120, [55, 55, 55, 255]); rectangle(60, Math.round(height / 2) - 5, width - 120, 10, [55, 55, 55, 255]);
  const blocks = [
    { x: 0, y: 0, label: "TL", color: MOCKUP_SAMPLE_CORNER_COLORS.TL }, { x: width - 100, y: 0, label: "TR", color: MOCKUP_SAMPLE_CORNER_COLORS.TR },
    { x: width - 100, y: height - 100, label: "BR", color: MOCKUP_SAMPLE_CORNER_COLORS.BR }, { x: 0, y: height - 100, label: "BL", color: MOCKUP_SAMPLE_CORNER_COLORS.BL },
  ];
  for (const block of blocks) {
    rectangle(block.x, block.y, 100, 100, block.color);
    [...block.label].forEach((letter, letterIndex) => glyphs[letter].forEach((row, y) => [...row].forEach((pixel, x) => { if (pixel === "1") rectangle(block.x + 14 + letterIndex * 38 + x * 6, block.y + 29 + y * 6, 6, 6, [255, 255, 255, 255]); })));
  }
  return sharp(bytes, { raw: { width, height, channels: 4 } }).png({ compressionLevel: 9, palette: false, adaptiveFiltering: false, progressive: false }).toBuffer();
}

function blend(destination: Buffer, offset: number, red: number, green: number, blue: number, alphaByte: number) {
  const alpha = alphaByte / 255; const oldAlpha = destination[offset + 3] / 255; const nextAlpha = alpha + oldAlpha * (1 - alpha);
  if (nextAlpha <= 0) { destination.fill(0, offset, offset + 4); return; }
  destination[offset] = Math.round((red * alpha + destination[offset] * oldAlpha * (1 - alpha)) / nextAlpha);
  destination[offset + 1] = Math.round((green * alpha + destination[offset + 1] * oldAlpha * (1 - alpha)) / nextAlpha);
  destination[offset + 2] = Math.round((blue * alpha + destination[offset + 2] * oldAlpha * (1 - alpha)) / nextAlpha);
  destination[offset + 3] = Math.round(nextAlpha * 255);
}
function samplePixel(bytes: Buffer, width: number, height: number, x: number, y: number): [number, number, number, number] {
  const sx = Math.max(0, Math.min(width - 1, x)); const sy = Math.max(0, Math.min(height - 1, y));
  const left = Math.floor(sx); const top = Math.floor(sy); const right = Math.min(width - 1, left + 1); const bottom = Math.min(height - 1, top + 1);
  const fx = sx - left; const fy = sy - top;
  const points = [[left, top, (1 - fx) * (1 - fy)], [right, top, fx * (1 - fy)], [left, bottom, (1 - fx) * fy], [right, bottom, fx * fy]];
  let alpha = 0; let red = 0; let green = 0; let blue = 0;
  for (const [px, py, weight] of points) { const offset = (py * width + px) * 4; const a = bytes[offset + 3] / 255; alpha += a * weight; red += bytes[offset] * a * weight; green += bytes[offset + 1] * a * weight; blue += bytes[offset + 2] * a * weight; }
  return alpha > 0 ? [red / alpha, green / alpha, blue / alpha, alpha * 255] : [0, 0, 0, 0];
}

export async function renderMockupPreview(configuration: MockupRenderInput): Promise<MockupPreview> {
  if (previewActive) throw new MockupBusyError();
  previewActive = true;
  try {
    const sources = [configuration.base, ...(configuration.overlay ? [configuration.overlay] : []), ...Object.values(configuration.artworks ?? {})];
    if (sources.some((bytes) => !Buffer.isBuffer(bytes)) || sources.reduce((sum, bytes) => sum + bytes.length, 0) > MOCKUP_MAX_INPUT_BYTES) throw new MockupRenderError("This room test exceeds the 256 MiB combined source-file limit. Choose smaller room, overlay or artwork files and test again.");
    return await renderComposition(configuration, { maxEdge: MOCKUP_PREVIEW_MAX_EDGE, maximumBytes: MOCKUP_PREVIEW_MAX_BYTES });
  } finally { previewActive = false; }
}
// The same homography/compositing implementation accepts already prepared
// paper. A prepared print's border and crop are part of its approved bytes;
// neither the template's test crop nor its sample placement may crop it again.
export async function renderPreparedMockup(configuration: PreparedMockupInput, options: { maxEdge: 2400; maximumBytes: number }): Promise<MockupPreview> {
  const sources = [...new Set([configuration.base, ...(configuration.overlay ? [configuration.overlay] : []), ...Object.values(configuration.papers)])];
  if (options.maxEdge !== 2400 || !Number.isSafeInteger(options.maximumBytes) || options.maximumBytes < 1 || options.maximumBytes > 32 * 1024 * 1024 || sources.some((bytes) => !Buffer.isBuffer(bytes)) || sources.reduce((sum, bytes) => sum + bytes.length, 0) > MOCKUP_MAX_INPUT_BYTES) throw new MockupRenderError("This scene exceeds its bounded private input or output limits.");
  if (configuration.openings.length !== Object.keys(configuration.papers).length || configuration.openings.some((opening) => !Object.hasOwn(configuration.papers, opening.id))) throw new MockupRenderError("Assign one approved print to each named frame opening.");
  return renderComposition(configuration, { ...options, papers: configuration.papers });
}
async function renderComposition(configuration: MockupRenderInput, options: { maxEdge: number; maximumBytes: number; papers?: Record<string, Buffer> }): Promise<MockupPreview> {
  const started = Date.now();
  try {
    const base = await inspectMockupSource(configuration.base, "base");
    const openings = normalizeMockupOpenings(configuration.openings, base);
    if (configuration.overlay) await inspectMockupSource(configuration.overlay, "overlay", base);
    const scale = Math.min(1, options.maxEdge / Math.max(base.width, base.height));
    const width = Math.max(1, Math.round(base.width * scale)); const height = Math.max(1, Math.round(base.height * scale));
    const canvas = await input(configuration.base).autoOrient().resize({ width, height, fit: "fill" }).toColourspace("srgb").ensureAlpha().raw().toBuffer();
    const preparedPapers = new Map<Buffer, { data: Buffer; info: { width: number; height: number } }>();
    for (const opening of openings) {
      if (Date.now() - started > 90_000) throw new MockupRenderError("The room test took too long. Use a smaller photograph or fewer openings, then test again.");
      const art = options.papers?.[opening.id] ?? (opening.placement.kind === "sample" ? await createMockupSample(opening.placement.orientation) : configuration.artworks?.[opening.placement.versionId]);
      if (!art) throw new MockupRenderError(`${opening.name}: the selected artwork version is no longer accessible. Choose an available version and test again.`);
      const prepared = Boolean(options.papers);
      let paper = prepared ? preparedPapers.get(art) : undefined;
      if (!paper) {
        const artwork = prepared ? await input(art, 200_000_000).metadata() : await inspectMockupSource(art, "base");
        if (!artwork.width || !artwork.height || ("pages" in artwork && (artwork.pages ?? 1) !== 1)) throw new MockupRenderError("The approved print paper could not be decoded.");
        const crop = prepared ? { left: 0, top: 0, width: artwork.width, height: artwork.height } : computeMockupCrop({ width: artwork.width, height: artwork.height }, opening.ratio, opening.crop);
        let pipeline = input(art, prepared ? 200_000_000 : ARTWORK_MAX_PIXELS).autoOrient();
        if (!prepared) pipeline = pipeline.extract(crop);
        paper = await pipeline.resize({ width: Math.min(2048, crop.width), height: Math.min(2048, crop.height), fit: "inside", withoutEnlargement: true, kernel: "lanczos3" }).toColourspace("srgb").ensureAlpha().raw().toBuffer({ resolveWithObject: true });
        if (prepared) preparedPapers.set(art, paper);
      }
      const inverse = invertMockupHomography(transformSquareToQuad(opening.corners));
      const minX = Math.max(0, Math.floor(Math.min(...opening.corners.map((point) => point.x)) * width / base.width));
      const maxX = Math.min(width - 1, Math.ceil(Math.max(...opening.corners.map((point) => point.x)) * width / base.width));
      const minY = Math.max(0, Math.floor(Math.min(...opening.corners.map((point) => point.y)) * height / base.height));
      const maxY = Math.min(height - 1, Math.ceil(Math.max(...opening.corners.map((point) => point.y)) * height / base.height));
      for (let y = minY; y <= maxY; y++) {
        if (y % 128 === 0 && Date.now() - started > 90_000) throw new MockupRenderError("The room test took too long. Use a smaller photograph or fewer openings, then test again.");
        for (let x = minX; x <= maxX; x++) {
          const point = { x: (x + 0.5) * base.width / width, y: (y + 0.5) * base.height / height };
          if (!pointInMockupOpening(point, opening.corners)) continue;
          const mapped = applyMockupHomography(inverse, point.x, point.y);
          if (mapped.x < -1e-7 || mapped.y < -1e-7 || mapped.x > 1 + 1e-7 || mapped.y > 1 + 1e-7) continue;
          const pixel = samplePixel(paper.data, paper.info.width, paper.info.height, mapped.x * (paper.info.width - 1), mapped.y * (paper.info.height - 1));
          blend(canvas, (y * width + x) * 4, ...pixel);
        }
      }
    }
    if (configuration.overlay) {
      const overlay = await input(configuration.overlay).autoOrient().resize({ width, height, fit: "fill" }).toColourspace("srgb").ensureAlpha().raw().toBuffer();
      for (let offset = 0; offset < overlay.length; offset += 4) if (overlay[offset + 3]) blend(canvas, offset, overlay[offset], overlay[offset + 1], overlay[offset + 2], overlay[offset + 3]);
    }
    const bytes = await sharp(canvas, { raw: { width, height, channels: 4 } }).png({ compressionLevel: 9, palette: false, progressive: false, adaptiveFiltering: false }).timeout({ seconds: 30 }).toBuffer();
    if (bytes.length > options.maximumBytes) throw new MockupRenderError("The private scene exceeds its output byte limit. Use a smaller photograph or fewer openings.");
    return { bytes, contentType: "image/png", byteSize: bytes.length, width, height, sha256: createHash("sha256").update(bytes).digest("hex"), hasAlpha: canvas.some((value, index) => index % 4 === 3 && value !== 255) };
  } catch (error) { if (error instanceof MockupRenderError) throw error; if (error instanceof Error && error.name === "MockupGeometryError") throw new MockupRenderError(error.message); throw new MockupRenderError(); }
}
