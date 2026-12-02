import "server-only";

import { createHash } from "node:crypto";
import sharp from "sharp";
import { ARTWORK_MAX_BYTES, ARTWORK_MAX_PIXELS } from "@/lib/artwork/config";
import type { PreviewSettings } from "@/lib/render-jobs/policy";

// The key includes the implementation and its native decoder/encoder version,
// so upgrading the renderer cannot silently replace an earlier logical output.
export const PREVIEW_RENDERER_VERSION = `preview-v1-sharp-${sharp.versions.sharp}-vips-${sharp.versions.vips}`;
export const PREVIEW_MAX_BYTES = 16 * 1024 * 1024;
export type ArtworkPreview = { bytes: Buffer; contentType: "image/png"; byteSize: number; width: number; height: number; sha256: string; hasAlpha: boolean };
export class PreviewRenderError extends Error {
  constructor() { super("The master could not be decoded into a preview. Check its original PNG or JPEG and retry, or upload a replacement master."); this.name = "PreviewRenderError"; }
}

export async function renderArtworkPreview(bytes: Buffer, settings: PreviewSettings): Promise<ArtworkPreview> {
  if (!Buffer.isBuffer(bytes) || bytes.length < 3 || bytes.length > ARTWORK_MAX_BYTES || ![512, 1024, 1600].includes(settings.maxEdge) || settings.format !== "png" || settings.fit !== "inside" || settings.withoutEnlargement !== true) throw new PreviewRenderError();
  const png = bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  const jpeg = bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
  if (!png && !jpeg) throw new PreviewRenderError();
  try {
    const { data, info } = await sharp(bytes, { failOn: "warning", limitInputPixels: ARTWORK_MAX_PIXELS, limitInputChannels: 5, sequentialRead: true })
      .autoOrient()
      .resize({ width: settings.maxEdge, height: settings.maxEdge, fit: "inside", withoutEnlargement: true, kernel: "lanczos3" })
      .png({ compressionLevel: 9, progressive: false, adaptiveFiltering: false, palette: false })
      .timeout({ seconds: 60 })
      .toBuffer({ resolveWithObject: true });
    if (!info.width || !info.height || info.width > settings.maxEdge || info.height > settings.maxEdge || data.length > PREVIEW_MAX_BYTES) throw new PreviewRenderError();
    return { bytes: data, contentType: "image/png", byteSize: data.length, width: info.width, height: info.height, sha256: createHash("sha256").update(data).digest("hex"), hasAlpha: info.channels === 2 || info.channels === 4 };
  } catch { throw new PreviewRenderError(); }
}

// Bound native parallelism separately from the number of claimed job items.
// The standalone worker calls this once; web requests do not render images.
export function configurePreviewRenderer() { sharp.concurrency(1); }
