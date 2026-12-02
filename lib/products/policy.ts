import "server-only";

import { createHash } from "node:crypto";
import { artworkFields, artworkInteger, artworkUuid } from "@/lib/artwork/policy";
import { canonicalMockupJson } from "@/lib/mockups/policy";
import { WorkspaceAccessError } from "@/lib/workspaces/access";

export type ProductType = "physical" | "digital";
export type ProductVariantStatus = "draft" | "active" | "archived";
export class ProductValidationError extends WorkspaceAccessError {
  constructor(readonly field: string, message: string, status = 400) { super(status, message); this.name = "ProductValidationError"; }
}
export function productFields(value: unknown, allowed: readonly string[]) { try { return artworkFields(value, allowed); } catch { throw new ProductValidationError("form", "Provide only the fields supported by this catalogue action."); } }
export function productText(value: unknown, field: string, maximum = 200): string { if (typeof value !== "string") throw new ProductValidationError(field, `Enter ${field}.`); const text = value.normalize("NFKC").replace(/\s+/gu, " ").trim(); if (!text || text.length > maximum || /[\u0000-\u001f\u007f]/u.test(text)) throw new ProductValidationError(field, `${field} must contain between 1 and ${maximum} characters.`); return text; }
export function productUuid(value: unknown, field: string) { try { return artworkUuid(value, field); } catch { throw new ProductValidationError(field, `Choose a valid ${field}.`); } }
export function productType(value: unknown): ProductType { if (value !== "physical" && value !== "digital") throw new ProductValidationError("type", "Choose a physical or digital product."); return value; }
export function normalizeSku(value: unknown): string { if (typeof value !== "string") throw new ProductValidationError("sku", "Enter a SKU containing letters, numbers, hyphens, underscores or periods."); const sku = value.trim().toUpperCase(); if (!/^[A-Z0-9][A-Z0-9._-]{0,63}$/u.test(sku)) throw new ProductValidationError("sku", "Use 1–64 SKU characters, beginning with a letter or number; letters, numbers, hyphens, underscores and periods are supported."); return sku; }
export function optionalSku(value: unknown) { return value === undefined || value === null || typeof value === "string" && !value.trim() ? null : normalizeSku(value); }
export function productStatus(value: unknown): ProductVariantStatus { if (value !== "draft" && value !== "active" && value !== "archived") throw new ProductValidationError("status", "Choose Draft, Active or Retired."); return value; }
export function normalizeVariantOptions(value: unknown, type: ProductType) {
  const input = productFields(value, ["size", "frame", "finish"]);
  function dimension(field: "size" | "frame" | "finish") { const value = input[field]; return value === undefined || value === null || typeof value === "string" && !value.trim() ? null : productText(value, field, 120); }
  const size = dimension("size"); let frame = dimension("frame"); const finish = dimension("finish");
  if (type === "physical") { if (!size) throw new ProductValidationError("size", "Enter the physical print size for this variant."); if (!frame || frame.toLowerCase() === "unframed") frame = "Unframed"; }
  else { if (frame) throw new ProductValidationError("frame", "A digital product cannot have a physical frame. Clear this field."); if (finish) throw new ProductValidationError("finish", "A digital product cannot have a physical finish. Clear this field."); }
  return { size, frame, finish, combinationKey: [size ?? "", frame ?? "", finish ?? ""].map((entry) => entry.toLowerCase()).join("\u001f") };
}
export function productHash(value: unknown) { return createHash("sha256").update(canonicalMockupJson(JSON.parse(JSON.stringify(value)))).digest("hex"); }
export function productPage(value: unknown) { try { return artworkInteger(typeof value === "string" && /^\d+$/u.test(value) ? Number(value) : value ?? 1, "products page", 1_000_000, 1); } catch { throw new ProductValidationError("page", "Choose a valid catalogue page."); } }
