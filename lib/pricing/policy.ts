import "server-only";
import { createHash } from "node:crypto";
import { canonicalMockupJson } from "@/lib/mockups/policy";
import { collectionPurchaseAt } from "@/lib/collections/policy";
import { productFields, productText, productUuid } from "@/lib/products/policy";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
import { calcPricingLine, type PricingInputs, type PricingLineResult } from "@/lib/pricing/calculations";
import { supplierCurrency } from "@/lib/suppliers/policy";
export class PricingValidationError extends WorkspaceAccessError {
    constructor(readonly field: string, message: string, status = 400) { super(status, message); this.name = "PricingValidationError"; }
}
export function pricingFields(value: unknown, allowed: readonly string[]) { try {
    return productFields(value, allowed);
}
catch {
    throw new PricingValidationError("form", "Provide only the supported pricing fields.");
} }
export function pricingText(value: unknown, field: string, maximum = 200) { try {
    return productText(value, field, maximum);
}
catch {
    throw new PricingValidationError(field, `Enter ${field} using 1–${maximum} characters.`);
} }
export function pricingUuid(value: unknown, field: string) { try {
    return productUuid(value, field);
}
catch {
    throw new PricingValidationError(field, `Choose a valid ${field}.`);
} }
export function pricingInteger(value: unknown, field: string, minimum = 1, maximum = 1000000) { if (typeof value !== "number" || !Number.isSafeInteger(value) || value < minimum || value > maximum)
    throw new PricingValidationError(field, `${field} must be a whole number between ${minimum} and ${maximum}.`); return value; }
export function pricingTime(value: unknown, field: string) { try {
    return collectionPurchaseAt(value);
}
catch {
    throw new PricingValidationError(field, "Enter a real calendar date and precise time with an explicit UTC offset.");
} }
export function pricingHash(value: unknown) { return createHash("sha256").update(canonicalMockupJson(JSON.parse(JSON.stringify(value)))).digest("hex"); }
export function normalizePricingInputs(value: unknown): PricingInputs {
    const money = ["itemPriceMinor", "discountMinor", "buyerDeliveryMinor", "productionCostMinor", "shippingCostMinor", "paymentFixedMinor", "listingFeeMinor", "otherCostMinor", "minNetItemPriceMinor", "targetContributionMinor"] as const;
    const rates = ["transactionFeeBps", "paymentFeeBps", "maxDiscountBps"] as const;
    const input = pricingFields(value, ["currency", "feeBasis", ...money, ...rates]);
    const nullable = (field: string, maximum: number) => input[field] === null || input[field] === undefined ? null : pricingInteger(input[field], field, 0, maximum);
    let currency: PricingInputs["currency"];
    try {
        currency = supplierCurrency(input.currency);
    }
    catch {
        throw new PricingValidationError("currency", "Choose GBP, EUR, USD, CAD or AUD.");
    }
    if (input.feeBasis !== null && input.feeBasis !== undefined && input.feeBasis !== "net_item" && input.feeBasis !== "net_item_and_delivery")
        throw new PricingValidationError("feeBasis", "Choose the explicitly assumed fee basis, or leave it unknown.");
    return { currency, feeBasis: input.feeBasis ?? null, ...Object.fromEntries(money.map((field) => [field, nullable(field, 1000000000)])), ...Object.fromEntries(rates.map((field) => [field, nullable(field, 10000)])) } as PricingInputs;
}
export type PricingSource = {
    kind: "supplier" | "assumption" | "digital";
    capturedAt: string;
    mappingId: string | null;
    optionId: string | null;
    supplierName: string | null;
    optionName: string | null;
    provenance: unknown;
    recordedCosts: {
        currency: string | null;
        productionCostMinor: number | null;
        shippingCostMinor: number | null;
    };
    reference: string | null;
};
export type PricingSnapshot = {
    profileId: string;
    revision: number;
    market: string;
    variant: {
        id: string;
        productId: string;
        sku: string;
        title: string;
        type: "physical" | "digital";
        size: string | null;
        frame: string | null;
        finish: string | null;
    };
    inputs: PricingInputs;
    source: PricingSource;
    calculation: PricingLineResult;
    effectiveFrom: string | null;
    exceptionRequestedReason: string | null;
    assumptionReference: string | null;
};
export function assertPricingSnapshotReady(snapshot: PricingSnapshot) {
    const calculated = calcPricingLine(snapshot.inputs, { sku: snapshot.variant.sku, type: snapshot.variant.type });
    if (!calculated.complete)
        throw new PricingValidationError("inputs", `Complete the pricing assumptions before requesting or approving this price: ${calculated.missing.map((field) => field.label).join(", ")}.`);
    if (pricingHash(calculated) !== pricingHash(snapshot.calculation))
        throw new PricingValidationError("calculation", "The retained calculation does not match the exact pricing inputs.", 409);
    if (snapshot.source.kind === "assumption" && !snapshot.source.reference)
        throw new PricingValidationError("sourceReference", "Record the source or reason for the operator cost assumption.");
    if (!snapshot.assumptionReference)
        throw new PricingValidationError("sourceReference", "Record the source or reason for the fee and cost assumptions before submitting this price.");
    if (calculated.breaches.length && !snapshot.exceptionRequestedReason)
        throw new PricingValidationError("exceptionRequestedReason", "Explain the exact floor or discount exception before requesting approval.");
    return calculated;
}
