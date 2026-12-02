import "server-only";

import { createHash } from "node:crypto";
import sharp from "sharp";
import { ARTWORK_MAX_BYTES, ARTWORK_MAX_PIXELS, type ArtworkContentType } from "@/lib/artwork/config";

export class ArtworkImageError extends Error {
  constructor(message = "Upload a complete, valid PNG or JPEG master, up to 100 MiB and 100 million pixels.") { super(message); this.name = "ArtworkImageError"; }
}
export type ArtworkImageMetadata = { contentType: ArtworkContentType; byteSize: number; width: number; height: number; sha256: string; hasAlpha: boolean };

// This reads the entire decoded image, rather than trusting a filename, browser
// MIME type or a valid-looking header. The original Buffer is never rewritten.
export async function validateArtworkImage(bytes: Buffer, declaredContentType?: string): Promise<ArtworkImageMetadata> {
  if (!Buffer.isBuffer(bytes) || bytes.length < 3 || bytes.length > ARTWORK_MAX_BYTES) throw new ArtworkImageError();
  const png = bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  const jpeg = bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
  const contentType: ArtworkContentType | null = png ? "image/png" : jpeg ? "image/jpeg" : null;
  if (!contentType || (declaredContentType !== undefined && declaredContentType !== contentType)) throw new ArtworkImageError();
  try {
    const image = sharp(bytes, { failOn: "warning", limitInputPixels: ARTWORK_MAX_PIXELS, limitInputChannels: 5, sequentialRead: true }).timeout({ seconds: 60 });
    const metadata = await image.metadata();
    const { width, height } = metadata;
    if (metadata.format !== (png ? "png" : "jpeg") || !width || !height || !Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width * height > ARTWORK_MAX_PIXELS || (metadata.pages ?? 1) !== 1) throw new ArtworkImageError();
    await image.stats();
    return { contentType, byteSize: bytes.length, width, height, sha256: createHash("sha256").update(bytes).digest("hex"), hasAlpha: metadata.hasAlpha === true };
  } catch { throw new ArtworkImageError(); }
}
