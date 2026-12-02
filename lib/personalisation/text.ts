// Shared configuration and Unicode validation. The server measures the exact
// bundled glyph outlines; client character counts do not predict visual fit.
export const PERSONALISATION_FONTS = [
  { id: "geist", name: "Geist Sans", label: "Geist Sans", family: "Geist", file: "Geist-Regular.ttf", sha256: "85a1c6b18a6b0a06dfe9fd4f6d6a5d4979f74ec861eaef4bc7868b5492b8a117", license: "OFL-1.1" },
  { id: "geist-mono", name: "Geist Mono", label: "Geist Mono", family: "Geist Mono", file: "GeistMono-Regular.ttf", sha256: "5a0de4b3d54ab272f76a1d8c84b7fb24c67bbec6591d5300e61c7bc10094b6c8", license: "OFL-1.1" },
] as const;
export type PersonalisationFontId = typeof PERSONALISATION_FONTS[number]["id"];
export type PersonalisationIssue = { code: "required" | "max-length" | "multiline" | "control-characters" | "bounds-overflow" | "unsupported-glyph"; message: string };
export type PersonalisationField = {
  id: string; label: string; bounds: { x: number; y: number; width: number; height: number };
  fontId: PersonalisationFontId; fontSize: number; minFontSize: number; lineHeight: number;
  color: string; align: "left" | "center" | "right"; maxLength: number; multiline: boolean; required: boolean;
  overflow: "reject" | "shrink"; sampleText: string;
};
export class PersonalisationTextError extends Error { readonly status = 400; constructor(message: string) { super(message); this.name = "PersonalisationTextError"; } }
const segmenter = new Intl.Segmenter("en", { granularity: "grapheme" });
export function normalizePersonalisationText(text: string) { return text.replace(/\r\n?/gu, "\n").replace(/[\u2028\u2029]/gu, "\n").normalize("NFC"); }
export function countPersonalisationCharacters(text: string) { return [...segmenter.segment(normalizePersonalisationText(text))].length; }
export function hasPersonalisationText(text: string) { return Boolean(text.replace(/[\s\p{Cf}]/gu, "")); }
function fields(value: unknown, allowed: readonly string[], label: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value) || ![Object.prototype, null].includes(Object.getPrototypeOf(value)) || Object.keys(value).some((key) => !allowed.includes(key))) throw new PersonalisationTextError(`Provide only the supported ${label} fields.`);
  return value as Record<string, unknown>;
}
function number(value: unknown, minimum: number, maximum: number, label: string, integer = false) {
  if (typeof value !== "number" || !Number.isFinite(value) || value < minimum || value > maximum || (integer && !Number.isSafeInteger(value))) throw new PersonalisationTextError(`Provide a valid ${label} between ${minimum} and ${maximum}.`);
  return Math.round(value * 1000) / 1000;
}
function boolean(value: unknown, fallback: boolean, label: string) { if (value === undefined) return fallback; if (typeof value !== "boolean") throw new PersonalisationTextError(`Choose whether ${label}.`); return value; }
export function normalizePersonalisationFields(value: unknown, size: { width: number; height: number }): PersonalisationField[] {
  if (!Number.isSafeInteger(size.width) || !Number.isSafeInteger(size.height) || size.width < 1 || size.height < 1 || size.width * size.height > 200_000_000) throw new PersonalisationTextError("Choose a verified approved print within its private pixel limit.");
  if (!Array.isArray(value) || value.length < 1 || value.length > 10) throw new PersonalisationTextError("Configure between one and ten named personalisation fields.");
  const seen = new Set<string>();
  return value.map((entry, index) => {
    const input = fields(entry, ["id", "label", "bounds", "fontId", "fontSize", "minFontSize", "lineHeight", "color", "align", "maxLength", "multiline", "required", "overflow", "sampleText"], "personalisation");
    if (typeof input.id !== "string" || !/^[A-Za-z0-9_-]{1,100}$/u.test(input.id) || seen.has(input.id)) throw new PersonalisationTextError(`Field ${index + 1}: use a unique stable field ID.`); seen.add(input.id);
    if (typeof input.label !== "string" || !input.label.trim() || input.label.trim().length > 120 || /[\u0000-\u001f\u007f]/u.test(input.label)) throw new PersonalisationTextError(`Field ${index + 1}: enter a short field label.`);
    const label = input.label.trim(); const rectangle = fields(input.bounds, ["x", "y", "width", "height"], "text bounds");
    const bounds = { x: number(rectangle.x, 0, size.width, `${label} X position`), y: number(rectangle.y, 0, size.height, `${label} Y position`), width: number(rectangle.width, 1, size.width, `${label} field width`), height: number(rectangle.height, 1, size.height, `${label} field height`) };
    if (bounds.x + bounds.width > size.width || bounds.y + bounds.height > size.height) throw new PersonalisationTextError(`${label}: keep the whole text field inside the approved print paper.`);
    const fontId = input.fontId ?? "geist"; if (!PERSONALISATION_FONTS.some((font) => font.id === fontId)) throw new PersonalisationTextError(`${label}: choose a bundled, licensed font.`);
    const fontSize = number(input.fontSize ?? 72, 8, 2000, `${label} font size`, true); const minFontSize = number(input.minFontSize ?? Math.min(24, fontSize), 8, fontSize, `${label} minimum font size`, true);
    const color = input.color ?? "#243A2B"; if (typeof color !== "string" || !/^#[a-f0-9]{6}$/iu.test(color)) throw new PersonalisationTextError(`${label}: choose a six-digit text colour.`);
    const align = input.align ?? "center"; if (align !== "left" && align !== "center" && align !== "right") throw new PersonalisationTextError(`${label}: choose left, centre or right alignment.`);
    const overflow = input.overflow ?? "reject"; if (overflow !== "reject" && overflow !== "shrink") throw new PersonalisationTextError(`${label}: reject oversized text or shrink it to the agreed minimum.`);
    const sample = input.sampleText ?? ""; if (typeof sample !== "string" || sample.length > 4000) throw new PersonalisationTextError(`${label}: keep the local sample within 4000 text code units.`);
    return { id: input.id, label, bounds, fontId: fontId as PersonalisationFontId, fontSize, minFontSize, lineHeight: number(input.lineHeight ?? 1.2, 0.8, 3, `${label} line height`), color: color.toUpperCase(), align,
      maxLength: number(input.maxLength ?? 40, 1, 200, `${label} character limit`, true), multiline: boolean(input.multiline, false, "this field permits multiple lines"), required: boolean(input.required, true, "this field is required"), overflow, sampleText: normalizePersonalisationText(sample) };
  });
}
export function validatePersonalisationText(field: PersonalisationField, value: string = field.sampleText) {
  const text = normalizePersonalisationText(value); const characterCount = countPersonalisationCharacters(text); const errors: PersonalisationIssue[] = [];
  if (field.required && !hasPersonalisationText(text)) errors.push({ code: "required", message: `${field.label}: enter the required sample text.` });
  if (characterCount > field.maxLength) errors.push({ code: "max-length", message: `${field.label}: this sample has ${characterCount} characters; the limit is ${field.maxLength}. Shorten the text before checking its visual fit.` });
  if (!field.multiline && text.includes("\n")) errors.push({ code: "multiline", message: `${field.label}: use one line, or explicitly allow multiple lines.` });
  if (/[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/u.test(text)) errors.push({ code: "control-characters", message: `${field.label}: remove unsupported control characters.` });
  return { text, valid: errors.length === 0, characterCount, errors };
}
