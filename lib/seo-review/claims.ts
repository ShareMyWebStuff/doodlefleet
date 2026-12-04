import "server-only";
import type { SeoAiCopy, SeoAiFacts, SeoAiField } from "./provider";

export type SeoClaimIssue = { field: SeoAiField; index?: number; code: string; message: string; fix: string; severity: "blocking"; origin: "claims" };

function normal(value: string) { return value.normalize("NFKC").toLocaleLowerCase("en-GB").replace(/[\u2010-\u2015]/gu, "-").replace(/\s+/gu, " ").trim(); }
/** Remove explicit negative examples before looking for an affirmative claim. */
function assertions(value: string) {
  return normal(value)
    .replace(/\b(?:no|without)\s+(?:an?\s+)?(?:included\s+)?frame(?:\s+(?:is\s+)?included)?\b/gu, " ")
    .replace(/\bframes?\s+(?:(?:is|are)\s+)?not\s+included\b/gu, " ")
    .replace(/\b(?:not|never)\s+(?:an?\s+)?(?:framed\s+(?:print|artwork|picture)|instant\s+(?:digital\s+)?download|digital\s+download|physical\s+(?:print|product)|fsc[ -]?certified|organic|recycled|waterproof|handmade|hand[ -]?painted)\b/gu, " ");
}
function positiveEvidence(facts: SeoAiFacts) {
  return facts.approvedStatements.flatMap((value) => value.split(/[.!;\n]/u)).filter((value) => !/[?]/u.test(value) && !/\b(?:no|not|never|without|cannot|assumption|unverified|unresolved|to confirm|awaiting|pending|unknown|isn't|aren't|doesn't|don't)\b/iu.test(value)).map(assertions).join("\n");
}
function offeredFrame(frame: string | null) {
  // PP-020 frame labels are merchant-entered text, not an enum. A label such
  // as "A4 unframed - print only" must never establish an included frame.
  const value = frame ? normal(frame) : "";
  return Boolean(value && !/\b(?:unframed|print\s+only|no[ -]+(?:frame|framing)|not\s+framed|without\s+(?:an?\s+)?frames?|frames?\s+(?:(?:is|are)\s+)?(?:not\s+included|excluded|sold\s+separately))\b|^(?:none|not included)$/iu.test(value));
}
const frameClaim = /\b(?:frames?\s+(?:is\s+|are\s+)?included|includes?\s+(?:an?\s+)?frames?|comes?\s+with\s+(?:an?\s+)?frames?|supplied\s+(?:with|in)\s+(?:an?\s+)?frame|framed|(?:with|in)\s+(?:an?\s+)?(?:[a-z-]+\s+){0,3}frame|(?:oak|walnut|pine|birch|wooden|wood)\s+frame)\b/iu;
const conditionalFrame = /\b(?:framed\s+option|(?:framed\s+or\s+unframed|unframed\s+or\s+framed)|optional\s+(?:[a-z]+\s+){0,3}frame|choose\s+(?:an?\s+)?(?:[a-z]+\s+){0,3}frame|frame\s+(?:option|available separately)|framing\s+(?:option|available))\b/iu;
const sizePattern = /\bA[0-6]\b|\b\d+(?:\.\d+)?\s*(?:x|\u00d7|by)\s*\d+(?:\.\d+)?(?:\s*(?:inches|inch|in|cm|mm))?\b/giu;
function sizeKey(value: string) { return normal(value).replace(/\b(?:inches|inch|in)\b/gu, "in").replace(/\u00d7|\bby\b/gu, "x").replace(/\s+/gu, ""); }

/** A deterministic guard for known risky claim classes, not an assertion that
 * arbitrary prose has been independently fact-checked. Human review remains
 * necessary. Research and pre-existing copy are deliberately absent here. */
export function validateSeoClaims(copy: Partial<SeoAiCopy>, facts: SeoAiFacts): SeoClaimIssue[] {
  const result: SeoClaimIssue[] = [], evidence = positiveEvidence(facts), variants = facts.variants;
  const framed = variants.filter((variant) => offeredFrame(variant.frame));
  const allUnframed = variants.length > 0 && !framed.length;
  const mixedFraming = framed.length > 0 && framed.length !== variants.length;
  const offeredSizes = new Set(variants.flatMap((variant) => variant.size?.match(sizePattern)?.map(sizeKey) ?? []));
  const hasEvidence = (pattern: RegExp) => pattern.test(evidence);
  const checks: { code: string; pattern: RegExp; label: string }[] = [
    { code: "claim_environment", pattern: /\b(?:eco[ -]?friendly|sustainab(?:le|ly)|biodegradable|carbon[ -]?neutral|organic|vegan)\b/iu, label: "environmental or material assurance" },
    { code: "claim_recycled", pattern: /\b(?:recycled|recyclable)\b/iu, label: "recycled or recyclable material" },
    { code: "claim_certification", pattern: /\b(?:fsc(?:[ -]?certified)?|pefc(?:[ -]?certified)?|certified|accredited)\b/iu, label: "certification" },
    { code: "claim_print_method", pattern: /\b(?:gicl[e\u00e9]e|lithograph|screen[ -]?printed|hand[ -]?painted|handmade)\b/iu, label: "production method" },
    { code: "claim_paper_quality", pattern: /\b(?:archival|museum[ -]?grade|acid[ -]?free|cotton\s+(?:rag|paper)|canvas|waterproof|fade[ -]?resistant|uv[ -]?resistant)\b/iu, label: "print material or durability" },
    { code: "claim_origin", pattern: /\b(?:made|printed|produced|manufactured)\s+in\s+(?:the\s+)?(?:uk|united kingdom|britain|england|scotland|wales|usa|united states|europe|eu|australia|canada)\b/iu, label: "production origin" },
    { code: "claim_delivery", pattern: /\b(?:free\s+(?:shipping|delivery|postage)|next[ -]?day\s+(?:delivery|dispatch|shipping)|(?:delivery|dispatch|shipping)\s+(?:within|in)\s+\d+\s+(?:working\s+|business\s+)?days?|guaranteed\s+delivery)\b/iu, label: "delivery promise" },
    { code: "claim_ranking", pattern: /\b(?:best[ -]?seller|bestselling|best[ -]?selling|top[ -]?rated|number\s+one|number\s+1|no\.?\s*1|award[ -]?winning|guaranteed\s+(?:results|satisfaction)|lifetime\s+guarantee)\b/iu, label: "ranking, award or guarantee" },
  ];
  function inspect(field: SeoAiField, raw: string, index?: number) {
    const value = assertions(raw), seen = new Set<string>();
    function add(code: string, message: string, fix: string) {
      if (seen.has(code)) return; seen.add(code);
      result.push({ field, ...(index === undefined ? {} : { index }), code, message, fix, severity: "blocking", origin: "claims" });
    }
    const frameClauses = value.split(/[.!?;\n]/u).filter((clause) => frameClaim.test(clause));
    if (frameClauses.some((clause) => allUnframed || mixedFraming && !conditionalFrame.test(clause) || !framed.length && !hasEvidence(frameClaim))) add("claim_frame_included", allUnframed ? "This wording claims a frame is included, but every offered catalogue variant is unframed." : mixedFraming ? "This wording implies every print includes a frame, but the listing also offers unframed variants." : "The included-frame claim has no supporting catalogue or approved brief evidence.", "Remove the included-frame wording, state that a frame is not included, or accurately identify an actually offered framed option.");
    if (facts.product?.type === "digital" && /\b(?:physical\s+(?:print|product)|posted\s+to|shipped\s+to|delivered\s+to\s+your\s+(?:home|door)|frame\s+included)\b/iu.test(value)) add("claim_physical_fulfilment", "This is a digital product; the proposed wording promises a physical item or shipment.", "Describe the actual digital delivery and remove promises of a physical print, frame or postal shipment.");
    if (facts.product?.type === "physical" && /\b(?:instant\s+(?:digital\s+)?download|digital\s+download|downloadable\s+(?:file|print))\b/iu.test(value)) add("claim_digital_delivery", "This is a physical product; the proposed wording promises a digital download.", "Remove the unsupported download promise and describe the actual physical product.");
    const mentionedSizes = raw.match(sizePattern) ?? [];
    if (offeredSizes.size && mentionedSizes.some((size) => !offeredSizes.has(sizeKey(size)))) add("claim_size", "The wording names a print size that is not among this listing's offered catalogue variants.", "Use only the sizes actually offered in the selected variants, or update and review the catalogue separately.");
    for (const wood of ["oak", "walnut", "pine", "birch"]) {
      if (new RegExp(`\\b${wood}\\s+(?:wood\\s+)?frame\\b`, "iu").test(value) && !variants.some((variant) => offeredFrame(variant.frame) && normal(variant.frame ?? "").includes(wood))) add("claim_frame_material", "The proposed frame material is not offered by this listing's catalogue variants.", "Name an actually available frame material or remove that claim.");
    }
    for (const check of checks) {
      for (const proposed of value.matchAll(new RegExp(check.pattern.source, "giu"))) {
        // Supporting some other word in the same class is not support for the
        // proposed assertion (for example, recyclable does not prove recycled).
        const exact = new RegExp(`\\b${proposed[0].replace(/[.*+?^${}()|[\]\\]/gu, "\\$&")}\\b`, "iu");
        if (!hasEvidence(exact)) add(check.code, `The proposed ${check.label} claim has no matching approved product evidence.`, "Remove or correct the claim. Keyword research, an assumption and earlier draft wording do not establish a product fact.");
      }
    }
  }
  if (copy.title !== undefined) inspect("title", copy.title);
  if (copy.description !== undefined) inspect("description", copy.description);
  for (const [index, tag] of (copy.tags ?? []).entries()) inspect("tags", tag, index);
  return result;
}
