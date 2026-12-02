import "server-only";

import { createHash } from "node:crypto";
import sharp from "sharp";
import { ARTWORK_MAX_BYTES, ARTWORK_MAX_PIXELS } from "@/lib/artwork/config";
import { computePrintGeometry, normalizePrintRenderSettings, PRINT_MAX_OUTPUT_PIXELS, PrintGeometryError, type PrintRenderSettings } from "@/lib/prints/geometry";

export const PRINT_RENDERER_VERSION = `print-v1-sharp-${sharp.versions.sharp}-vips-${sharp.versions.vips}`;
export const PRINT_MAX_BYTES = ARTWORK_MAX_BYTES;
export const PRINT_PROOF_MAX_EDGE = 1600;
export type PrintArtworkOutput = { bytes: Buffer; contentType: "image/png" | "image/jpeg"; byteSize: number; width: number; height: number; sha256: string; hasAlpha: boolean };
export class PrintRenderError extends Error {
  constructor(message = "The print could not be rendered from this exact master and saved crop. Check the source image and print settings, then retry.") { super(message); this.name = "PrintRenderError"; }
}

// Both purposes build the same full-resolution canvas first. The proof is a
// downsample of those actual encoded output bytes, not a second crop calculated
// against a thumbnail. Extract uses the saved original encoded-pixel grid; EXIF
// auto-orientation is deliberately not applied to this coordinate system.
export async function renderPrintArtwork(bytes: Buffer, value: PrintRenderSettings): Promise<PrintArtworkOutput> {
  if (!Buffer.isBuffer(bytes) || bytes.length < 3 || bytes.length > ARTWORK_MAX_BYTES) throw new PrintRenderError();
  try {
    const settings = normalizePrintRenderSettings(value); const geometry = computePrintGeometry(settings.source, settings.print);
    const input = sharp(bytes, { failOn: "warning", limitInputPixels: ARTWORK_MAX_PIXELS, limitInputChannels: 5, sequentialRead: true }).timeout({ seconds: 60 });
    const metadata = await input.metadata();
    if (!["png", "jpeg"].includes(metadata.format ?? "") || (metadata.pages ?? 1) !== 1 || metadata.width !== settings.source.width || metadata.height !== settings.source.height) throw new PrintRenderError("The master pixels differ from the dimensions used to save this print crop. Choose the correct version and review it again.");
    const resized = await input.extract(settings.crop).resize({ width: geometry.artworkOutputRect.width, height: geometry.artworkOutputRect.height, fit: "inside", withoutEnlargement: false, kernel: "lanczos3" }).png({ compressionLevel: 9, palette: false, progressive: false, adaptiveFiltering: false }).toBuffer({ resolveWithObject: true });
    const borderPixels = Math.round((settings.print.border.unit === "in" ? settings.print.border.size : settings.print.border.unit === "mm" ? settings.print.border.size / 25.4 : settings.print.border.size / 2.54) * settings.print.ppi);
    const left = borderPixels + Math.round((geometry.outputPixels.width - 2 * borderPixels - resized.info.width) / 2);
    const top = borderPixels + Math.round((geometry.outputPixels.height - 2 * borderPixels - resized.info.height) / 2);
    const right = geometry.outputPixels.width - left - resized.info.width; const bottom = geometry.outputPixels.height - top - resized.info.height;
    if ([left, right, top, bottom].some((edge) => edge < 0)) throw new PrintRenderError();
    let canvas = sharp(resized.data, { limitInputPixels: PRINT_MAX_OUTPUT_PIXELS, failOn: "warning" }).extend({ left, right, top, bottom, background: settings.print.border.color }).withMetadata({ density: settings.print.ppi }).timeout({ seconds: 60 });
    if (settings.print.format === "jpeg") canvas = canvas.flatten({ background: "#FFFFFF" }).jpeg({ quality: settings.print.quality, chromaSubsampling: "4:4:4", progressive: false, mozjpeg: false });
    else canvas = canvas.png({ compressionLevel: 9, palette: false, progressive: false, adaptiveFiltering: false });
    const full = await canvas.toBuffer({ resolveWithObject: true });
    if (full.info.width !== geometry.outputPixels.width || full.info.height !== geometry.outputPixels.height || full.data.length > PRINT_MAX_BYTES) throw new PrintRenderError("The print exceeds the private output limit or its final dimensions could not be verified. Choose a smaller print or JPEG output.");
    const result = settings.kind === "print-preview"
      ? await sharp(full.data, { failOn: "warning", limitInputPixels: PRINT_MAX_OUTPUT_PIXELS }).resize({ width: PRINT_PROOF_MAX_EDGE, height: PRINT_PROOF_MAX_EDGE, fit: "inside", withoutEnlargement: true, kernel: "lanczos3" }).png({ compressionLevel: 9, palette: false, progressive: false, adaptiveFiltering: false }).timeout({ seconds: 60 }).toBuffer({ resolveWithObject: true })
      : full;
    return { bytes: result.data, contentType: settings.kind === "print-preview" || settings.print.format === "png" ? "image/png" : "image/jpeg", byteSize: result.data.length, width: result.info.width, height: result.info.height, sha256: createHash("sha256").update(result.data).digest("hex"), hasAlpha: result.info.channels === 2 || result.info.channels === 4 };
  } catch (error) {
    if (error instanceof PrintRenderError) throw error;
    if (error instanceof PrintGeometryError) throw new PrintRenderError(error.message);
    throw new PrintRenderError();
  }
}

// Print outputs have their own processing limit. This does not loosen the
// PP-013 limits for user-uploaded source masters or PP-014 small previews.
export async function validatePrintOutput(bytes: Buffer, contentType: "image/png" | "image/jpeg") {
  if (!Buffer.isBuffer(bytes) || bytes.length < 3 || bytes.length > PRINT_MAX_BYTES) throw new PrintRenderError("The retained print exceeds the private output byte limit.");
  const png = bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  const jpeg = bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
  if ((contentType === "image/png" && !png) || (contentType === "image/jpeg" && !jpeg) || !["image/png", "image/jpeg"].includes(contentType)) throw new PrintRenderError("The retained print is not the required PNG or JPEG image.");
  try {
    const image = sharp(bytes, { failOn: "warning", limitInputPixels: PRINT_MAX_OUTPUT_PIXELS, limitInputChannels: 5, sequentialRead: true }).timeout({ seconds: 60 });
    const metadata = await image.metadata();
    if (metadata.format !== (contentType === "image/png" ? "png" : "jpeg") || !metadata.width || !metadata.height || metadata.width * metadata.height > PRINT_MAX_OUTPUT_PIXELS || (metadata.pages ?? 1) !== 1) throw new PrintRenderError();
    await image.stats();
    return { contentType, byteSize: bytes.length, width: metadata.width, height: metadata.height, sha256: createHash("sha256").update(bytes).digest("hex"), hasAlpha: metadata.hasAlpha === true };
  } catch { throw new PrintRenderError("The retained print could not be decoded and verified. Retry or choose a smaller output."); }
}
