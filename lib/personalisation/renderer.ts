import "server-only";

import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import sharp from "sharp";
import fontkitModule from "next/dist/compiled/@next/font/dist/fontkit";
import nextPackage from "next/package.json";
import { ARTWORK_MAX_BYTES } from "@/lib/artwork/config";
import { validatePrintOutput } from "@/lib/prints/renderer";
import { hasPersonalisationText, normalizePersonalisationFields, PERSONALISATION_FONTS, PersonalisationTextError, validatePersonalisationText, type PersonalisationField, type PersonalisationFontId, type PersonalisationIssue } from "@/lib/personalisation/text";

export const PERSONALISATION_PREVIEW_MAX_EDGE = 1600;
export const PERSONALISATION_PREVIEW_MAX_BYTES = 16 * 1024 * 1024;
export const PERSONALISATION_RENDERER_VERSION = `personalisation-v1-${sharp.versions.sharp}-${sharp.versions.vips}-fk${nextPackage.version}-${PERSONALISATION_FONTS.map((font) => font.sha256.slice(0, 8)).join("-")}`;
export class PersonalisationRenderError extends Error { readonly status: number = 400; constructor(message = "The private sample could not be rendered from this approved print and its bundled fonts.") { super(message); this.name = "PersonalisationRenderError"; } }
export class PersonalisationBusyError extends PersonalisationRenderError { readonly status = 503; constructor() { super("Another personalisation preview is running on this server. Wait, then retry this saved sample."); this.name = "PersonalisationBusyError"; } }
export type PersonalisationFieldResult = { fieldId: string; valid: boolean; characterCount: number; fontSize: number; requestedFontSize: number; measuredWidth: number; measuredHeight: number; shrunk: boolean; errors: PersonalisationIssue[] };
export type PersonalisationPreviewResult = { bytes: Buffer | null; contentType: "image/png"; byteSize: number; width: number; height: number; sha256: string | null; fits: boolean; fields: PersonalisationFieldResult[]; rendererVersion: string };
type Box = { minX: number; minY: number; maxX: number; maxY: number };
type Glyph = { id: number; path: { toSVG(): string } };
type Run = { glyphs: Glyph[]; positions: { xAdvance: number; yAdvance: number; xOffset: number; yOffset: number }[]; advanceWidth: number; bbox: Box };
type Font = { familyName: string; unitsPerEm: number; layout(text: string): Run; hasGlyphForCodePoint(codePoint: number): boolean };
type FontFactory = (bytes: Buffer) => Font;
const fontPromises = new Map<PersonalisationFontId, Promise<Font>>();
let active = false;

async function fontFor(id: PersonalisationFontId): Promise<Font> {
  const definition = PERSONALISATION_FONTS.find((font) => font.id === id);
  if (!definition) throw new PersonalisationRenderError("Choose one of the bundled licensed fonts.");
  let promise = fontPromises.get(id);
  if (!promise) {
    promise = (async () => {
      const bytes = await readFile(resolve(process.cwd(), "public", "fonts", "personalisation", definition.file));
      if (createHash("sha256").update(bytes).digest("hex") !== definition.sha256) throw new Error("font-integrity");
      const exported = fontkitModule as { default?: unknown } | FontFactory;
      const factory = typeof exported === "function" ? exported : exported?.default;
      if (typeof factory !== "function") throw new Error("font-reader");
      const font = (factory as FontFactory)(bytes);
      if (font.familyName !== definition.family || !Number.isFinite(font.unitsPerEm) || font.unitsPerEm < 1) throw new Error("font-identity");
      return font;
    })();
    fontPromises.set(id, promise);
    // A deployment or transient file read can be corrected without preserving
    // a rejected promise. No filesystem/provider exception reaches the client.
    void promise.catch(() => { if (fontPromises.get(id) === promise) fontPromises.delete(id); });
  }
  try { return await promise; }
  catch { throw new PersonalisationRenderError("The bundled font could not be verified. Restore the packaged font files before generating this preview."); }
}
const finiteBox = (box: Box) => [box.minX, box.minY, box.maxX, box.maxY].every(Number.isFinite);
function measure(runs: Run[], font: Font, fontSize: number, lineHeight: number) {
  const scale = fontSize / font.unitsPerEm; const advance = fontSize * lineHeight;
  let minimumY = Infinity; let maximumY = -Infinity; let width = 0;
  for (let index = 0; index < runs.length; index++) {
    const run = runs[index]; if (!finiteBox(run.bbox)) continue;
    width = Math.max(width, (Math.max(run.advanceWidth, run.bbox.maxX) - Math.min(0, run.bbox.minX)) * scale);
    minimumY = Math.min(minimumY, index * advance - run.bbox.maxY * scale); maximumY = Math.max(maximumY, index * advance - run.bbox.minY * scale);
  }
  if (!Number.isFinite(minimumY)) return { width: 0, height: 0, minimumY: 0 };
  const first = runs.findIndex((run) => finiteBox(run.bbox)); let last = runs.length - 1;
  while (last >= 0 && !finiteBox(runs[last].bbox)) last--;
  minimumY -= Math.max(0, first) * advance; maximumY += Math.max(0, runs.length - 1 - last) * advance;
  return { width: Math.ceil(width), height: Math.ceil(maximumY - minimumY), minimumY };
}
function glyphPaths(field: PersonalisationField, runs: Run[], font: Font, fontSize: number, minimumY: number) {
  const scale = fontSize / font.unitsPerEm; const paths: string[] = [];
  runs.forEach((run, index) => {
    if (!finiteBox(run.bbox)) return;
    const minimumX = Math.min(0, run.bbox.minX) * scale; const lineWidth = (Math.max(run.advanceWidth, run.bbox.maxX) - Math.min(0, run.bbox.minX)) * scale;
    const alignment = field.align === "center" ? (field.bounds.width - lineWidth) / 2 : field.align === "right" ? field.bounds.width - lineWidth : 0;
    let penX = 0; let penY = 0;
    run.glyphs.forEach((glyph, glyphIndex) => {
      const position = run.positions[glyphIndex]; const data = glyph.path.toSVG();
      if (data) paths.push(`<path d="${data}" fill="${field.color}" transform="translate(${field.bounds.x + alignment - minimumX + (penX + position.xOffset) * scale} ${field.bounds.y - minimumY + index * fontSize * field.lineHeight - (penY + position.yOffset) * scale}) scale(${scale} ${-scale})"/>`);
      penX += position.xAdvance; penY += position.yAdvance;
    });
  });
  return paths.join("");
}

async function layoutPersonalisationField(field: PersonalisationField, value = field.sampleText) {
  let outlines = "";
  const validated = validatePersonalisationText(field, value); const errors = [...validated.errors]; let effective = field.fontSize; let measuredWidth = 0; let measuredHeight = 0;
  if (!errors.length && hasPersonalisationText(validated.text)) {
    const font = await fontFor(field.fontId);
    if ([...validated.text].some((character) => character !== "\n" && !font.hasGlyphForCodePoint(character.codePointAt(0)!))) errors.push({ code: "unsupported-glyph", message: `${field.label}: this font does not support every sample character. Choose another bundled font or change the sample; no system font is substituted.` });
    else {
      const runs = validated.text.split("\n").map((line) => font.layout(line));
      const fits = (size: number) => { const measured = measure(runs, font, size, field.lineHeight); return measured.width <= field.bounds.width && measured.height <= field.bounds.height; };
      if (!fits(effective) && field.overflow === "shrink") {
        let low = field.minFontSize; let high = field.fontSize;
        while (low < high) { const middle = Math.ceil((low + high) / 2); if (fits(middle)) low = middle; else high = middle - 1; }
        effective = low;
      }
      const measured = measure(runs, font, effective, field.lineHeight); measuredWidth = measured.width; measuredHeight = measured.height;
      if (!fits(effective)) errors.push({ code: "bounds-overflow", message: `${field.label}: the sample needs ${measuredWidth} × ${measuredHeight}px, but the field allows ${field.bounds.width} × ${field.bounds.height}px${field.overflow === "shrink" ? ` at the minimum ${field.minFontSize}px font size` : ""}. Shorten the wording, enlarge the field or change the agreed type settings.` });
      else outlines = glyphPaths(field, runs, font, effective, measured.minimumY);
    }
  }
  const result = { fieldId: field.id, valid: errors.length === 0, characterCount: validated.characterCount, fontSize: effective, requestedFontSize: field.fontSize, measuredWidth, measuredHeight, shrunk: effective < field.fontSize, errors };
  return { result, text: validated.text, outlines };
}

/** Uses the same verified font outlines, wrapping and shrink rules as PP019's
 * preview without loading or generating a production file. */
export async function validatePersonalisationWording(snapshot: import("@/lib/personalisation/policy").PersonalisationSnapshot, value: string): Promise<{ valid: boolean; issues: string[] }> {
  const field = normalizePersonalisationFields([snapshot.field], snapshot.print)[0];
  const definition = PERSONALISATION_FONTS.find((font) => font.id === field.fontId);
  if (!definition || snapshot.font.id !== definition.id || snapshot.font.sha256 !== definition.sha256) throw new PersonalisationRenderError("The agreed personalisation font could not be verified.");
  const measured = await layoutPersonalisationField(field, value);
  return { valid: measured.result.valid, issues: measured.result.errors.map((issue) => issue.message) };
}

/** Full-resolution rendering uses the very same verified outlines and layout as
 * the purchase-time design. Buyer previews must be resized from these bytes,
 * never generated independently from sample text. */
export async function renderPersonalisationProduction(configuration: { base: Buffer; snapshot: import("@/lib/personalisation/policy").PersonalisationSnapshot; text: string }): Promise<{ bytes: Buffer; contentType: "image/png"; byteSize: number; width: number; height: number; sha256: string; hasAlpha: boolean }> {
  try {
    const { base, snapshot, text } = configuration;
    if (!Buffer.isBuffer(base) || base.length < 3 || base.length > ARTWORK_MAX_BYTES) throw new PersonalisationRenderError("The purchased approved print is outside the private file limit.");
    if (createHash("sha256").update(base).digest("hex") !== snapshot.print.checksum) throw new PersonalisationRenderError("The purchased approved print failed its exact-byte integrity check.");
    const png = base.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
    const jpeg = base[0] === 255 && base[1] === 216 && base[2] === 255;
    if (!png && !jpeg) throw new PersonalisationRenderError("The purchased approved print must be a complete PNG or JPEG file.");
    const verified = await validatePrintOutput(base, png ? "image/png" : "image/jpeg");
    if (verified.width !== snapshot.print.width || verified.height !== snapshot.print.height) throw new PersonalisationRenderError("The purchased print dimensions differ from the agreed design.");
    const validation = await validatePersonalisationWording(snapshot, text);
    if (!validation.valid) throw new PersonalisationRenderError("The buyer wording does not fit the purchase-time design. Correct the wording before rendering a production file.");
    const field = normalizePersonalisationFields([snapshot.field], snapshot.print)[0];
    const layout = await layoutPersonalisationField(field, text);
    const svg = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${verified.width}" height="${verified.height}" viewBox="0 0 ${verified.width} ${verified.height}">${layout.outlines}</svg>`);
    const metadata = await sharp(base).metadata();
    const bytes = await sharp(base, { failOn: "warning", limitInputPixels: 200_000_000, limitInputChannels: 5, sequentialRead: true })
      .composite([{ input: svg }]).withMetadata({ density: metadata.density ?? 300 })
      .png({ compressionLevel: 9, palette: false, progressive: false, adaptiveFiltering: false }).timeout({ seconds: 90 }).toBuffer();
    if (bytes.length > ARTWORK_MAX_BYTES) throw new PersonalisationRenderError("The personalised production file exceeds the 100 MiB private file limit.");
    const output = await sharp(bytes).metadata();
    return { bytes, contentType: "image/png", byteSize: bytes.length, width: verified.width, height: verified.height, sha256: createHash("sha256").update(bytes).digest("hex"), hasAlpha: output.hasAlpha === true };
  } catch (error) {
    if (error instanceof PersonalisationRenderError) throw error;
    throw new PersonalisationRenderError("The exact purchased print and buyer wording could not be rendered. Retained versions have not been replaced.");
  }
}

export async function renderPersonalisationPreview(configuration: { base: Buffer; fields: PersonalisationField[] }): Promise<PersonalisationPreviewResult> {
  if (active) throw new PersonalisationBusyError(); active = true;
  try {
    const bytes = configuration.base;
    if (!Buffer.isBuffer(bytes) || bytes.length < 3 || bytes.length > ARTWORK_MAX_BYTES) throw new PersonalisationRenderError("Choose a retained approved print within the private file limit.");
    const png = bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
    const jpeg = bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
    if (!png && !jpeg) throw new PersonalisationRenderError("The approved base must be a complete PNG or JPEG print file.");
    const metadata = await sharp(bytes, { failOn: "warning", limitInputPixels: 200_000_000, limitInputChannels: 5 }).metadata();
    if (!metadata.width || !metadata.height || (metadata.pages ?? 1) !== 1 || !["png", "jpeg"].includes(metadata.format ?? "") || (metadata.orientation ?? 1) !== 1) throw new PersonalisationRenderError("The approved paper dimensions or orientation could not be verified.");
    const fields = normalizePersonalisationFields(configuration.fields, { width: metadata.width, height: metadata.height });
    const scale = Math.min(1, PERSONALISATION_PREVIEW_MAX_EDGE / Math.max(metadata.width, metadata.height));
    const width = Math.max(1, Math.round(metadata.width * scale)); const height = Math.max(1, Math.round(metadata.height * scale));
    const results: PersonalisationFieldResult[] = []; const outlines: string[] = [];
    for (const field of fields) {
      const layout = await layoutPersonalisationField(field);
      results.push(layout.result); outlines.push(layout.outlines);
    }
    const result = { contentType: "image/png" as const, width, height, fits: results.every((field) => field.valid), fields: results, rendererVersion: PERSONALISATION_RENDERER_VERSION };
    if (!result.fits) return { ...result, bytes: null, byteSize: 0, sha256: null };
    await validatePrintOutput(bytes, png ? "image/png" : "image/jpeg");
    const paper = await sharp(bytes, { failOn: "warning", limitInputPixels: 200_000_000, limitInputChannels: 5, sequentialRead: true }).resize({ width, height, fit: "fill" }).png().timeout({ seconds: 60 }).toBuffer();
    const svg = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${metadata.width} ${metadata.height}" preserveAspectRatio="none">${outlines.join("")}</svg>`);
    const output = await sharp(paper).composite([{ input: svg }]).png({ compressionLevel: 9, palette: false, progressive: false, adaptiveFiltering: false }).timeout({ seconds: 30 }).toBuffer();
    if (output.length > PERSONALISATION_PREVIEW_MAX_BYTES) throw new PersonalisationRenderError("The private sample preview exceeds its 16 MiB limit.");
    return { ...result, bytes: output, byteSize: output.length, sha256: createHash("sha256").update(output).digest("hex") };
  } catch (error) {
    if (error instanceof PersonalisationRenderError) throw error;
    if (error instanceof PersonalisationTextError) throw new PersonalisationRenderError(error.message);
    throw new PersonalisationRenderError();
  } finally { active = false; }
}
