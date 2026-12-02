// Image-space geometry shared by the editor and the private compositor. All
// coordinates address the oriented original photograph, never viewport pixels.
export const MOCKUP_MAX_OPENINGS = 10;
export const MOCKUP_RATIOS = { "ISO-A": [1, Math.SQRT2], "2:3": [2, 3], "3:4": [3, 4], "4:5": [4, 5], "11:14": [11, 14], "5:7": [5, 7] } as const;
export type MockupRatioFamily = keyof typeof MOCKUP_RATIOS;
export type MockupOrientation = "portrait" | "landscape";
export type MockupPoint = { x: number; y: number };
export type MockupCorners = [MockupPoint, MockupPoint, MockupPoint, MockupPoint];
export type MockupRatio = { family: MockupRatioFamily; orientation: MockupOrientation; overridden: boolean };
export type MockupPlacement = { kind: "sample"; orientation: MockupOrientation } | { kind: "artwork"; versionId: string };
export type MockupOpening = { id: string; name: string; corners: MockupCorners; ratio: MockupRatio; crop: MockupPoint; placement: MockupPlacement };
export type MockupSize = { width: number; height: number };
export type MockupCrop = { left: number; top: number; width: number; height: number };
export type MockupHomography = [number, number, number, number, number, number, number, number, number];
export class MockupGeometryError extends Error { constructor(message: string) { super(message); this.name = "MockupGeometryError"; } }

function object(value: unknown, allowed: readonly string[], label: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value) || ![Object.prototype, null].includes(Object.getPrototypeOf(value)) || Object.keys(value).some((key) => !allowed.includes(key))) throw new MockupGeometryError(`Provide only the supported ${label} fields.`);
  return value as Record<string, unknown>;
}
function finite(value: unknown, minimum: number, maximum: number, label: string) {
  if (typeof value !== "number" || !Number.isFinite(value) || value < minimum || value > maximum) throw new MockupGeometryError(`Provide a valid ${label}.`);
  return Math.round(value * 1000) / 1000;
}
function dimensions(size: MockupSize) {
  if (!size || !Number.isSafeInteger(size.width) || !Number.isSafeInteger(size.height) || size.width < 1 || size.height < 1 || size.width * size.height > 100_000_000) throw new MockupGeometryError("Choose a valid source image within the 100-million-pixel limit.");
  return size;
}
function orientation(value: unknown): MockupOrientation {
  if (value !== "portrait" && value !== "landscape") throw new MockupGeometryError("Choose portrait or landscape paper.");
  return value;
}
export function mockupPaperAspect(ratio: Pick<MockupRatio, "family" | "orientation"> & { overridden?: boolean }) {
  if (!Object.hasOwn(MOCKUP_RATIOS, ratio.family)) throw new MockupGeometryError("Choose a supported paper ratio.");
  const pair = MOCKUP_RATIOS[ratio.family];
  return orientation(ratio.orientation) === "portrait" ? pair[0] / pair[1] : pair[1] / pair[0];
}
const cross = (a: MockupPoint, b: MockupPoint, c: MockupPoint) => (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
const distance = (a: MockupPoint, b: MockupPoint) => Math.hypot(a.x - b.x, a.y - b.y);
export function mockupPolygonArea(corners: readonly MockupPoint[]) {
  return corners.reduce((total, point, index) => { const next = corners[(index + 1) % corners.length]; return total + point.x * next.y - next.x * point.y; }, 0) / 2;
}
export function validateMockupCorners(corners: readonly MockupPoint[], size: MockupSize, name = "Opening"): asserts corners is MockupCorners {
  dimensions(size);
  if (!Array.isArray(corners) || corners.length !== 4) throw new MockupGeometryError(`${name}: mark four inside corners in order: top left, top right, bottom right, bottom left.`);
  if (corners.some((point) => !point || !Number.isFinite(point.x) || !Number.isFinite(point.y) || point.x < 0 || point.y < 0 || point.x > size.width || point.y > size.height)) throw new MockupGeometryError(`${name}: keep every corner inside the oriented photograph.`);
  for (let index = 0; index < 4; index++) for (let other = index + 1; other < 4; other++) {
    if (distance(corners[index], corners[other]) < 1) throw new MockupGeometryError(`${name}: corners coincide or are too close. Separate the four inside corners.`);
  }
  if (corners.some((point, index) => cross(point, corners[(index + 1) % 4], corners[(index + 2) % 4]) <= 1e-6)) throw new MockupGeometryError(`${name}: corners cross or fold inward. Use top left, top right, bottom right, bottom left in that order.`);
  if (corners.some((point, index) => distance(point, corners[(index + 1) % 4]) < 4) || mockupPolygonArea(corners) < 64) throw new MockupGeometryError(`${name}: this opening is too small or narrow to place artwork. Mark a usable inside-frame shape.`);
  try { const inverse = invertMockupHomography(transformSquareToQuad(corners)); const middle = applyMockupHomography(inverse, corners.reduce((sum, point) => sum + point.x / 4, 0), corners.reduce((sum, point) => sum + point.y / 4, 0)); if (!Number.isFinite(middle.x) || !Number.isFinite(middle.y)) throw new Error(); }
  catch { throw new MockupGeometryError(`${name}: the corner geometry is unusable. Spread the corners into a clear four-sided opening.`); }
}

// Separating axes detect intersections as well as complete containment. Shared
// edges are allowed; two openings must not share any positive-area interior.
export function mockupOpeningsOverlap(a: readonly MockupPoint[], b: readonly MockupPoint[]) {
  for (const polygon of [a, b]) for (let index = 0; index < polygon.length; index++) {
    const point = polygon[index]; const next = polygon[(index + 1) % polygon.length];
    const axis = { x: -(next.y - point.y), y: next.x - point.x };
    const first = a.map((value) => value.x * axis.x + value.y * axis.y); const second = b.map((value) => value.x * axis.x + value.y * axis.y);
    if (Math.max(...first) <= Math.min(...second) + 1e-7 || Math.max(...second) <= Math.min(...first) + 1e-7) return false;
  }
  return true;
}
export function suggestMockupRatio(corners: readonly MockupPoint[]): { family: MockupRatioFamily; orientation: MockupOrientation; approximate: true } {
  if (corners.length !== 4 || corners.some((point) => !point || !Number.isFinite(point.x) || !Number.isFinite(point.y))) throw new MockupGeometryError("Mark four corners before suggesting a paper ratio.");
  const width = (distance(corners[0], corners[1]) + distance(corners[2], corners[3])) / 2;
  const height = (distance(corners[0], corners[3]) + distance(corners[1], corners[2])) / 2;
  if (width < 1 || height < 1) throw new MockupGeometryError("Separate the frame corners before suggesting a paper ratio.");
  const selectedOrientation = width > height ? "landscape" : "portrait";
  const measured = Math.min(width, height) / Math.max(width, height);
  let family: MockupRatioFamily = "ISO-A"; let score = Infinity;
  for (const [key, pair] of Object.entries(MOCKUP_RATIOS)) { const difference = Math.abs(Math.log(measured / (pair[0] / pair[1]))); if (difference < score) { family = key as MockupRatioFamily; score = difference; } }
  return { family, orientation: selectedOrientation, approximate: true };
}
export function normalizeMockupOpenings(value: unknown, size: MockupSize): MockupOpening[] {
  dimensions(size);
  if (!Array.isArray(value) || value.length < 1 || value.length > MOCKUP_MAX_OPENINGS) throw new MockupGeometryError(`Mark between 1 and ${MOCKUP_MAX_OPENINGS} frame openings.`);
  const ids = new Set<string>();
  const openings = value.map((entry, index) => {
    const raw = object(entry, ["id", "name", "corners", "ratio", "crop", "placement"], "opening");
    if (typeof raw.name !== "string" || !raw.name.trim() || raw.name.trim().length > 200 || /[\u0000-\u001f\u007f]/u.test(raw.name)) throw new MockupGeometryError(`Opening ${index + 1}: enter a name between 1 and 200 characters.`);
    const name = raw.name.trim();
    if (typeof raw.id !== "string" || !/^[A-Za-z0-9_-]{1,100}$/u.test(raw.id) || ids.has(raw.id)) throw new MockupGeometryError(`${name}: give each opening its own stable identifier.`);
    ids.add(raw.id);
    if (!Array.isArray(raw.corners) || raw.corners.length !== 4) throw new MockupGeometryError(`${name}: mark all four inside corners.`);
    const corners = raw.corners.map((point, cornerIndex) => {
      const rawPoint = object(point, ["x", "y"], "corner");
      if (typeof rawPoint.x !== "number" || typeof rawPoint.y !== "number" || !Number.isFinite(rawPoint.x) || !Number.isFinite(rawPoint.y)) throw new MockupGeometryError(`${name}: corner ${cornerIndex + 1} needs numeric coordinates.`);
      if (rawPoint.x < 0 || rawPoint.y < 0 || rawPoint.x > size.width || rawPoint.y > size.height) throw new MockupGeometryError(`${name}: corner ${cornerIndex + 1} falls outside the image. Use X between 0 and ${size.width} and Y between 0 and ${size.height}.`);
      return { x: finite(rawPoint.x, 0, size.width, `${name} corner X`), y: finite(rawPoint.y, 0, size.height, `${name} corner Y`) };
    }) as MockupCorners;
    validateMockupCorners(corners, size, name);
    const suggested = suggestMockupRatio(corners);
    const ratio = object(raw.ratio ?? { ...suggested, overridden: false, approximate: undefined }, ["family", "orientation", "overridden", "approximate"], "paper ratio");
    if (!Object.hasOwn(MOCKUP_RATIOS, String(ratio.family)) || (ratio.overridden !== undefined && typeof ratio.overridden !== "boolean") || (ratio.approximate !== undefined && ratio.approximate !== true)) throw new MockupGeometryError(`${name}: choose a supported paper ratio.`);
    const selectedRatio: MockupRatio = { family: ratio.family as MockupRatioFamily, orientation: orientation(ratio.orientation), overridden: ratio.overridden === true };
    const crop = object(raw.crop ?? { x: 0.5, y: 0.5 }, ["x", "y"], "crop position");
    const position = { x: finite(crop.x, 0, 1, `${name} horizontal crop position`), y: finite(crop.y, 0, 1, `${name} vertical crop position`) };
    const placement = object(raw.placement ?? { kind: "sample", orientation: selectedRatio.orientation }, ["kind", "orientation", "versionId"], "test placement");
    let selectedPlacement: MockupPlacement;
    if (placement.kind === "sample" && placement.versionId === undefined) selectedPlacement = { kind: "sample", orientation: orientation(placement.orientation) };
    else if (placement.kind === "artwork" && placement.orientation === undefined && typeof placement.versionId === "string" && /^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/iu.test(placement.versionId)) selectedPlacement = { kind: "artwork", versionId: placement.versionId.toLowerCase() };
    else throw new MockupGeometryError(`${name}: choose a portrait/landscape sample or an exact accessible artwork version.`);
    return { id: raw.id, name, corners, ratio: selectedRatio, crop: position, placement: selectedPlacement };
  });
  for (let index = 0; index < openings.length; index++) for (let other = index + 1; other < openings.length; other++) if (mockupOpeningsOverlap(openings[index].corners, openings[other].corners)) throw new MockupGeometryError(`${openings[index].name} overlaps ${openings[other].name}. Separate the inside openings so artwork placement is unambiguous.`);
  return openings;
}
export function computeMockupCrop(original: MockupSize, ratio: Pick<MockupRatio, "family" | "orientation"> & { overridden?: boolean }, position: MockupPoint = { x: 0.5, y: 0.5 }): MockupCrop {
  const size = dimensions(original); const aspect = mockupPaperAspect(ratio);
  const x = finite(position.x, 0, 1, "horizontal crop position"); const y = finite(position.y, 0, 1, "vertical crop position");
  const width = size.width / size.height > aspect ? Math.max(1, Math.round(size.height * aspect)) : size.width;
  const height = size.width / size.height > aspect ? size.height : Math.max(1, Math.round(size.width / aspect));
  return { left: Math.round((size.width - width) * x), top: Math.round((size.height - height) * y), width, height };
}
export const cropMockupArtwork = computeMockupCrop;

// Eight unknown coefficients map a unit paper square to the four image-space
// corners. Coordinate normalisation keeps large source images well conditioned.
export function transformSquareToQuad(corners: readonly MockupPoint[]): MockupHomography {
  if (corners.length !== 4) throw new MockupGeometryError("Four corners are required for perspective placement.");
  const scale = Math.max(1, ...corners.flatMap((point) => [Math.abs(point.x), Math.abs(point.y)]));
  const square = [[0, 0], [1, 0], [1, 1], [0, 1]];
  const rows: number[][] = [];
  for (let index = 0; index < 4; index++) { const [u, v] = square[index]; const x = corners[index].x / scale; const y = corners[index].y / scale; rows.push([u, v, 1, 0, 0, 0, -u * x, -v * x, x], [0, 0, 0, u, v, 1, -u * y, -v * y, y]); }
  for (let column = 0; column < 8; column++) {
    let pivot = column; for (let row = column + 1; row < 8; row++) if (Math.abs(rows[row][column]) > Math.abs(rows[pivot][column])) pivot = row;
    if (Math.abs(rows[pivot][column]) < 1e-12) throw new MockupGeometryError("This frame cannot produce a stable perspective placement.");
    [rows[pivot], rows[column]] = [rows[column], rows[pivot]];
    const divisor = rows[column][column]; for (let item = column; item < 9; item++) rows[column][item] /= divisor;
    for (let row = 0; row < 8; row++) if (row !== column) { const factor = rows[row][column]; for (let item = column; item < 9; item++) rows[row][item] -= factor * rows[column][item]; }
  }
  const coefficients = rows.map((row) => row[8]);
  return [coefficients[0] * scale, coefficients[1] * scale, coefficients[2] * scale, coefficients[3] * scale, coefficients[4] * scale, coefficients[5] * scale, coefficients[6], coefficients[7], 1];
}
export function applyMockupHomography(matrix: readonly number[], x: number, y: number): MockupPoint {
  const denominator = matrix[6] * x + matrix[7] * y + matrix[8];
  if (!Number.isFinite(denominator) || Math.abs(denominator) < 1e-12) throw new MockupGeometryError("Perspective placement is not usable at this point.");
  return { x: (matrix[0] * x + matrix[1] * y + matrix[2]) / denominator, y: (matrix[3] * x + matrix[4] * y + matrix[5]) / denominator };
}
export const applyHomography = applyMockupHomography;
export function invertMockupHomography(matrix: readonly number[]): MockupHomography {
  const [a, b, c, d, e, f, g, h, i] = matrix;
  const inverse = [e * i - f * h, c * h - b * i, b * f - c * e, f * g - d * i, a * i - c * g, c * d - a * f, d * h - e * g, b * g - a * h, a * e - b * d];
  const determinant = a * inverse[0] + b * inverse[3] + c * inverse[6];
  if (!Number.isFinite(determinant) || Math.abs(determinant) < 1e-12) throw new MockupGeometryError("This frame cannot produce a stable perspective placement.");
  return inverse.map((value) => value / determinant) as MockupHomography;
}
export function pointInMockupOpening(point: MockupPoint, corners: readonly MockupPoint[]) { return corners.every((corner, index) => cross(corner, corners[(index + 1) % corners.length], point) >= -1e-7); }
