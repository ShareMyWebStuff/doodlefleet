// Shared by the editor, preflight and worker. Coordinates always address the
// encoded pixels retained by PP-013, never a browser-scaled preview image.
export const PRINT_PPI = 300;
export const PRINT_MAX_PIXELS = 100_000_000;
export const PRINT_MAX_OUTPUT_PIXELS = 200_000_000;
export const PRINT_ISO_MM = { A0: [841, 1189], A1: [594, 841], A2: [420, 594], A3: [297, 420], A4: [210, 297], A5: [148, 210], A6: [105, 148], A7: [74, 105], A8: [52, 74], A9: [37, 52], A10: [26, 37] } as const;
export const PRINT_RATIOS = { "2:3": [2, 3], "3:4": [3, 4], "4:5": [4, 5], "11:14": [11, 14], "5:7": [5, 7] } as const;
export type PrintFamily = keyof typeof PRINT_ISO_MM | keyof typeof PRINT_RATIOS;
export type PrintUnit = "in" | "mm" | "cm";
export type PixelRect = { left: number; top: number; width: number; height: number };
export type ProtectedArea = { x: number; y: number; width: number; height: number; label: string };
export type PrintSource = { width: number; height: number };
export type PrintSettings = {
  kind: "print"; coordinateSystem: "encoded-master-pixels";
  size: { family: PrintFamily; width: number; height: number; unit: PrintUnit; orientation: "portrait" | "landscape" };
  mode: "fit" | "fill"; position: { x: number; y: number };
  border: { size: number; unit: PrintUnit; color: string };
  ppi: 300; format: "png" | "jpeg"; quality: number; protectedAreas: ProtectedArea[];
};
export type PrintGeometry = {
  crop: PixelRect; sourceRemaining: PrintSource; outputPixels: PrintSource; artworkOutputRect: PixelRect;
  physicalArtworkInches: PrintSource; effectivePpi: { x: number; y: number; minimum: number };
  qualityPass: boolean; outputWithinLimits: boolean; trimIssues: { label: string; reason: string }[]; failures: string[];
};
export type PrintRenderSettings = { kind: "print-preview" | "print-full"; print: PrintSettings; source: PrintSource; crop: PixelRect };
export class PrintGeometryError extends Error { constructor(message: string) { super(message); this.name = "PrintGeometryError"; } }
function fields(value: unknown, allowed: readonly string[], label: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value) || Object.keys(value).some((key) => !allowed.includes(key))) throw new PrintGeometryError(`Provide only the supported ${label} fields.`);
  return value as Record<string, unknown>;
}
function number(value: unknown, minimum: number, maximum: number, label: string): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < minimum || value > maximum) throw new PrintGeometryError(`Provide a valid ${label}.`);
  return Math.round(value * 1_000_000) / 1_000_000;
}
function unit(value: unknown): PrintUnit { if (!["in", "mm", "cm"].includes(value as string)) throw new PrintGeometryError("Choose inches, millimetres or centimetres."); return value as PrintUnit; }
export function printInches(value: number, measurementUnit: PrintUnit) { return measurementUnit === "in" ? value : measurementUnit === "mm" ? value / 25.4 : value / 2.54; }
function fromMm(value: number, measurementUnit: PrintUnit) { return measurementUnit === "mm" ? value : measurementUnit === "cm" ? value / 10 : value / 25.4; }
function source(value: PrintSource): PrintSource {
  if (!value || !Number.isSafeInteger(value.width) || !Number.isSafeInteger(value.height) || value.width < 1 || value.height < 1 || value.width * value.height > PRINT_MAX_PIXELS) throw new PrintGeometryError("Choose a valid master within the private artwork pixel limit.");
  return { width: value.width, height: value.height };
}
export function normalizePrintSettings(value: unknown): PrintSettings {
  const input = fields(value, ["kind", "coordinateSystem", "size", "mode", "position", "border", "ppi", "format", "quality", "protectedAreas"], "print");
  if ((input.kind !== undefined && input.kind !== "print") || (input.coordinateSystem !== undefined && input.coordinateSystem !== "encoded-master-pixels")) throw new PrintGeometryError("Print coordinates must use the original encoded master pixels.");
  const size = fields(input.size, ["family", "width", "height", "unit", "orientation"], "physical size");
  if (!Object.hasOwn(PRINT_ISO_MM, String(size.family)) && !Object.hasOwn(PRINT_RATIOS, String(size.family))) throw new PrintGeometryError("Choose an ISO A-series size or a supported print ratio.");
  if (!["portrait", "landscape"].includes(size.orientation as string)) throw new PrintGeometryError("Choose portrait or landscape.");
  const family = size.family as PrintFamily; const measurementUnit = unit(size.unit); const orientation = size.orientation as "portrait" | "landscape";
  let width = number(size.width, 0.01, 2000, "physical width"); let height = number(size.height, 0.01, 2000, "physical height");
  if (printInches(width, measurementUnit) > 80 || printInches(height, measurementUnit) > 80) throw new PrintGeometryError("Choose physical dimensions no larger than 80 inches per edge.");
  if (Object.hasOwn(PRINT_ISO_MM, family)) {
    const pair = PRINT_ISO_MM[family as keyof typeof PRINT_ISO_MM];
    const expectedWidth = fromMm(pair[orientation === "portrait" ? 0 : 1], measurementUnit); const expectedHeight = fromMm(pair[orientation === "portrait" ? 1 : 0], measurementUnit);
    if (Math.abs(width / expectedWidth - 1) > 0.002 || Math.abs(height / expectedHeight - 1) > 0.002) throw new PrintGeometryError("Use the actual physical dimensions for the selected ISO A size and orientation.");
    width = Math.round(expectedWidth * 1_000_000) / 1_000_000; height = Math.round(expectedHeight * 1_000_000) / 1_000_000;
  } else {
    const pair = PRINT_RATIOS[family as keyof typeof PRINT_RATIOS]; const ratio = orientation === "portrait" ? pair[0] / pair[1] : pair[1] / pair[0];
    if (Math.abs(width / height / ratio - 1) > 0.00001) throw new PrintGeometryError("Physical dimensions must match the selected ratio and orientation.");
  }
  if (!["fit", "fill"].includes(input.mode as string)) throw new PrintGeometryError("Choose Fit whole artwork or Fill and crop.");
  const position = fields(input.position ?? { x: 0.5, y: 0.5 }, ["x", "y"], "crop position");
  const border = fields(input.border ?? { size: 0, unit: measurementUnit, color: "#FFFFFF" }, ["size", "unit", "color"], "border");
  const borderUnit = unit(border.unit); const borderSize = number(border.size, 0, 2000, "border size");
  if (typeof border.color !== "string" || (!/^#[a-f\d]{6}$/iu.test(border.color) && border.color !== "transparent")) throw new PrintGeometryError("Choose a six-digit border colour or transparent.");
  if (input.ppi !== undefined && input.ppi !== PRINT_PPI) throw new PrintGeometryError("This print workflow uses a 300-PPI output target; density metadata cannot improve source resolution.");
  const format = input.format ?? "png"; if (!["png", "jpeg"].includes(format as string)) throw new PrintGeometryError("Choose PNG or JPEG output.");
  const quality = number(input.quality ?? 90, 80, 100, "output quality"); if (!Number.isInteger(quality)) throw new PrintGeometryError("Choose an integer output quality from 80 to 100.");
  const areas = input.protectedAreas ?? []; if (!Array.isArray(areas) || areas.length > 25) throw new PrintGeometryError("Record at most 25 known text or protected areas.");
  const protectedAreas = areas.map((entry) => {
    const area = fields(entry, ["x", "y", "width", "height", "label"], "protected area");
    if (typeof area.label !== "string" || !area.label.trim() || area.label.trim().length > 200 || /[\u0000-\u001f\u007f]/u.test(area.label)) throw new PrintGeometryError("Give each protected area a short descriptive label.");
    const rect = { x: number(area.x, 0, 1_000_000, "protected-area X"), y: number(area.y, 0, 1_000_000, "protected-area Y"), width: number(area.width, 1, 1_000_000, "protected-area width"), height: number(area.height, 1, 1_000_000, "protected-area height"), label: area.label.trim() };
    if (![rect.x, rect.y, rect.width, rect.height].every(Number.isInteger)) throw new PrintGeometryError("Protected areas must use whole original-master pixels.");
    return rect;
  });
  return { kind: "print", coordinateSystem: "encoded-master-pixels", size: { family, width, height, unit: measurementUnit, orientation }, mode: input.mode as "fit" | "fill", position: { x: number(position.x, 0, 1, "horizontal crop position"), y: number(position.y, 0, 1, "vertical crop position") }, border: { size: borderSize, unit: borderUnit, color: border.color === "transparent" ? "transparent" : border.color.toUpperCase() }, ppi: PRINT_PPI, format: format as "png" | "jpeg", quality, protectedAreas };
}
export function computePrintGeometry(original: PrintSource, value: PrintSettings): PrintGeometry {
  const master = source(original); const settings = normalizePrintSettings(value);
  const widthInches = printInches(settings.size.width, settings.size.unit); const heightInches = printInches(settings.size.height, settings.size.unit);
  const width = Math.max(1, Math.round(widthInches * PRINT_PPI)); const height = Math.max(1, Math.round(heightInches * PRINT_PPI));
  const border = Math.round(printInches(settings.border.size, settings.border.unit) * PRINT_PPI);
  const innerWidth = width - 2 * border; const innerHeight = height - 2 * border;
  if (innerWidth < 1 || innerHeight < 1) throw new PrintGeometryError("Reduce the border so an artwork area remains inside the print.");
  let cropWidth = master.width; let cropHeight = master.height;
  if (settings.mode === "fill") {
    if (master.width / master.height > innerWidth / innerHeight) cropWidth = Math.max(1, Math.round(master.height * innerWidth / innerHeight));
    else cropHeight = Math.max(1, Math.round(master.width * innerHeight / innerWidth));
  }
  const crop: PixelRect = { left: Math.round((master.width - cropWidth) * settings.position.x), top: Math.round((master.height - cropHeight) * settings.position.y), width: cropWidth, height: cropHeight };
  const scale = Math.min(innerWidth / crop.width, innerHeight / crop.height);
  const artworkWidth = Math.min(innerWidth, Math.max(1, Math.round(crop.width * scale))); const artworkHeight = Math.min(innerHeight, Math.max(1, Math.round(crop.height * scale)));
  const artworkOutputRect = { left: border + Math.round((innerWidth - artworkWidth) / 2), top: border + Math.round((innerHeight - artworkHeight) / 2), width: artworkWidth, height: artworkHeight };
  // Quality belongs to the requested physical print, not a rounded output
  // pixel count divided by density metadata. Rounding 2400.3 pixels to 2400
  // must not manufacture a 300-PPI source-quality pass.
  const physicalArtworkInches = { width: widthInches * artworkWidth / width, height: heightInches * artworkHeight / height };
  const x = crop.width / physicalArtworkInches.width; const y = crop.height / physicalArtworkInches.height;
  const minimum = Math.min(x, y); const qualityPass = minimum + 1e-9 >= PRINT_PPI;
  const trimIssues = settings.protectedAreas.flatMap((area) => {
    if (area.x + area.width > master.width || area.y + area.height > master.height) throw new PrintGeometryError("Keep protected areas within the original master dimensions.");
    return area.x < crop.left || area.y < crop.top || area.x + area.width > crop.left + crop.width || area.y + area.height > crop.top + crop.height ? [{ label: area.label, reason: "This known text or protected area crosses the saved trim boundary. Reposition the crop, use Fit whole artwork or revise the source." }] : [];
  });
  const outputWithinLimits = width * height <= PRINT_MAX_OUTPUT_PIXELS;
  const failures: string[] = [];
  if (!qualityPass) failures.push("The original pixels remaining inside the printed artwork area provide less than the 300-PPI merchant target. Choose a smaller print, reduce the crop, add an appropriate border or replace the master with a higher-resolution source.");
  if (trimIssues.length) failures.push("Known text or protected content crosses the trim boundary. Adjust the crop or source before approval.");
  if (!outputWithinLimits) failures.push("This output exceeds the 200-million-pixel print processing limit. Choose a smaller physical size before rendering.");
  return { crop, sourceRemaining: { width: crop.width, height: crop.height }, outputPixels: { width, height }, artworkOutputRect, physicalArtworkInches, effectivePpi: { x, y, minimum }, qualityPass, outputWithinLimits, trimIssues, failures };
}
export function createPrintRenderSettings(original: PrintSource, value: PrintSettings, purpose: PrintRenderSettings["kind"]): PrintRenderSettings {
  const master = source(original); const print = normalizePrintSettings(value); const geometry = computePrintGeometry(master, print);
  if (!["print-preview", "print-full"].includes(purpose)) throw new PrintGeometryError("Choose a print proof or full-resolution print render.");
  if (!geometry.outputWithinLimits) throw new PrintGeometryError(geometry.failures[geometry.failures.length - 1]);
  return { kind: purpose, print, source: master, crop: geometry.crop };
}
export function normalizePrintRenderSettings(value: unknown): PrintRenderSettings {
  const input = fields(value, ["kind", "print", "source", "crop"], "saved print render");
  const original = fields(input.source, ["width", "height"], "saved source");
  const result = createPrintRenderSettings({ width: original.width as number, height: original.height as number }, normalizePrintSettings(input.print), input.kind as PrintRenderSettings["kind"]);
  const crop = fields(input.crop, ["left", "top", "width", "height"], "saved crop");
  if (Object.keys(result.crop).some((key) => crop[key] !== result.crop[key as keyof PixelRect])) throw new PrintGeometryError("The saved crop no longer matches the exact master and print settings. Save and review the current crop again.");
  return result;
}
