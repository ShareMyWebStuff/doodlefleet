import "server-only";

import { createHash } from "node:crypto";
import { artworkText } from "@/lib/artwork/policy";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
import { computePrintGeometry, normalizePrintSettings, PrintGeometryError, type PrintSettings, type PrintSource } from "@/lib/prints/geometry";

export function defaultPrintSettings(): PrintSettings {
  return normalizePrintSettings({ size: { family: "4:5", width: 8, height: 10, unit: "in", orientation: "portrait" }, mode: "fill", position: { x: 0.5, y: 0.5 }, border: { size: 0, unit: "in", color: "#FFFFFF" }, ppi: 300, format: "png", quality: 90, protectedAreas: [] });
}
export function preparePrintSettings(value: unknown, source: PrintSource) {
  try { const settings = value === undefined ? defaultPrintSettings() : normalizePrintSettings(value); return { settings, geometry: computePrintGeometry(source, settings) }; }
  catch (error) { if (error instanceof PrintGeometryError) throw new WorkspaceAccessError(400, error.message); throw error; }
}
export function printHash(value: unknown) { return createHash("sha256").update(JSON.stringify(value)).digest("hex"); }
export function printChecksum(value: unknown) {
  if (typeof value !== "string" || !/^[a-f0-9]{64}$/u.test(value)) throw new WorkspaceAccessError(400, "Provide the exact displayed file checksum.");
  return value;
}
export function printPurpose(value: unknown): "preview" | "full" {
  if (value !== "preview" && value !== "full") throw new WorkspaceAccessError(400, "Choose the print preview or full-resolution file.");
  return value;
}
export function printNotes(value: unknown) { return value === undefined || value === null || value === "" ? null : artworkText(value, "Visual review notes", 2000); }
