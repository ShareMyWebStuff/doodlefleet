import "server-only";
import { createHash } from "node:crypto";
import { canonicalMockupJson } from "@/lib/mockups/policy";
import { productFields, productText, productUuid, optionalSku } from "@/lib/products/policy";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
export class CollectionValidationError extends WorkspaceAccessError {
    constructor(readonly field: string, message: string, status = 400) {
        super(status, message);
        this.name = "CollectionValidationError";
    }
}
export function collectionFields(value: unknown, allowed: readonly string[]) {
    try {
        return productFields(value, allowed);
    }
    catch {
        throw new CollectionValidationError("form", "Provide only the fields supported by this collection or set action.");
    }
}
export function collectionText(value: unknown, field: string, maximum = 200) {
    try {
        return productText(value, field, maximum);
    }
    catch {
        throw new CollectionValidationError(field, `Enter ${field} using 1–${maximum} characters.`);
    }
}
export function collectionUuid(value: unknown, field: string) {
    try {
        return productUuid(value, field);
    }
    catch {
        throw new CollectionValidationError(field, `Choose a valid ${field}.`);
    }
}
export function collectionInteger(value: unknown, field: string, minimum = 1, maximum = 999) {
    if (typeof value !== "number" || !Number.isSafeInteger(value) || value < minimum || value > maximum)
        throw new CollectionValidationError(field, `${field} must be a whole number between ${minimum} and ${maximum}.`);
    return value;
}
export function collectionHash(value: unknown) {
    return createHash("sha256").update(canonicalMockupJson(JSON.parse(JSON.stringify(value)))).digest("hex");
}
export function collectionSku(value: unknown) {
    try {
        return optionalSku(value);
    }
    catch {
        throw new CollectionValidationError("sku", "Use 1–64 SKU characters, beginning with a letter or number; letters, numbers, hyphens, underscores and periods are supported.");
    }
}
export function collectionPurchaseAt(value: unknown) {
    if (typeof value !== "string" || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?(?:Z|[+-]\d\d:\d\d)$/u.test(value))
        throw new CollectionValidationError("purchaseAt", "Enter a precise purchase timestamp with its UTC offset.");
    const at = new Date(value);
    const day = new Date(`${value.slice(0, 10)}T00:00:00.000Z`);
    if (!Number.isFinite(at.getTime()) || !Number.isFinite(day.getTime()) || day.toISOString().slice(0, 10) !== value.slice(0, 10) || Number(value.slice(11, 13)) > 23 || Number(value.slice(14, 16)) > 59 || Number(value.slice(17, 19)) > 59)
        throw new CollectionValidationError("purchaseAt", "Enter a real calendar date, time and timezone.");
    return at;
}
export type SetComponentInput = {
    variantId: string;
    quantity: number;
    artworkVersionId?: string;
};
export function collectionComponents(value: unknown): SetComponentInput[] {
    if (!Array.isArray(value) || value.length < 1 || value.length > 50)
        throw new CollectionValidationError("components", "Choose between 1 and 50 component variants.");
    const components = value.map((item, index) => {
        const fields = collectionFields(item, ["variantId", "quantity", "artworkVersionId"]);
        return {
            variantId: collectionUuid(fields.variantId, `components.${index}.variantId`),
            quantity: collectionInteger(fields.quantity, `components.${index}.quantity`),
            ...(fields.artworkVersionId !== undefined ? { artworkVersionId: collectionUuid(fields.artworkVersionId, `components.${index}.artworkVersionId`) } : {}),
        };
    });
    if (new Set(components.map((component) => component.variantId)).size !== components.length)
        throw new CollectionValidationError("components", "Choose each variant once and record its quantity on that row.");
    return components;
}
