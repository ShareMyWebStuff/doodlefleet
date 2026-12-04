import assert from "node:assert/strict";
import test from "node:test";
import { validateSeoClaims } from "../lib/seo-review/claims";
import type { SeoAiFacts } from "../lib/seo-review/provider";

function facts(): SeoAiFacts { return { product: { id: "kingfisher", name: "Kingfisher print", type: "physical" }, variants: [{ id: "a4", size: "A4", frame: "Unframed", finish: "Matte" }], approvedStatements: [] }; }

test("PP047 catalogue framing overrides unsupported assertions, while explicit no-frame wording clears the blocker", () => {
  const source = facts(); source.approvedStatements = ["Frame included in the proposed future range"];
  for (const title of ["Kingfisher print, frame included", "Kingfisher print includes a frame", "Framed Kingfisher print", "Framed bird print", "Kingfisher print in a black frame", "Kingfisher print with oak frame"]) assert.ok(validateSeoClaims({ title }, source).some((issue) => issue.code === "claim_frame_included"));
  for (const title of ["Unframed Kingfisher print", "Kingfisher print - frame not included", "Kingfisher print without a frame", "Kingfisher print - no frame included"]) assert.deepEqual(validateSeoClaims({ title }, source), []);
});

test("PP047 mixed framing must be described as an option in the same clause", () => {
  const source = facts(); source.variants.push({ id: "a4-oak", size: "A4", frame: "Light oak", finish: "Matte" });
  assert.ok(validateSeoClaims({ description: "Frame included. Optional oak frame available." }, source).some((issue) => issue.code === "claim_frame_included"));
  assert.deepEqual(validateSeoClaims({ description: "Optional oak frame available for the Kingfisher print." }, source), []);
  assert.deepEqual(validateSeoClaims({ description: "Choose a framed or unframed Kingfisher print." }, source), []);
  assert.ok(validateSeoClaims({ title: "Kingfisher print with walnut frame" }, source).some((issue) => issue.code === "claim_frame_material"));
});

test("PP047 freeform unframed catalogue labels cannot establish an included frame", () => {
  for (const frame of ["Unframed print", "Unframed - print only", "A4 UNFRAMED option", "Print only", "No-frame poster", "Without a frame", "Frame not included", "Frames are not included", "Frame sold separately"]) {
    const source = facts(); source.variants[0].frame = frame;
    source.approvedStatements = ["Frame included in the proposed future range"];
    assert.ok(validateSeoClaims({ title: "Kingfisher print - frame included" }, source).some((issue) => issue.code === "claim_frame_included"), frame);
    assert.deepEqual(validateSeoClaims({ title: "Unframed Kingfisher print - frame not included" }, source), [], frame);
  }
  const mixed = facts(); mixed.variants[0].frame = "Unframed - print only";
  mixed.variants.push({ id: "a4-oak", size: "A4", frame: "Light oak", finish: "Matte" });
  assert.ok(validateSeoClaims({ title: "Kingfisher print - frame included" }, mixed).some((issue) => issue.code === "claim_frame_included"));
  assert.deepEqual(validateSeoClaims({ title: "Kingfisher print with an optional oak frame" }, mixed), []);
});

test("PP047 research and old copy cannot substantiate certification, material or delivery promises", () => {
  const source = facts();
  const unsupported = validateSeoClaims({ title: "Eco-friendly FSC certified archival Kingfisher print", description: "Made in the UK with free delivery", tags: ["bestselling print"] }, source);
  for (const code of ["claim_environment", "claim_certification", "claim_paper_quality", "claim_origin", "claim_delivery", "claim_ranking"]) assert.ok(unsupported.some((issue) => issue.code === code), code);
  source.approvedStatements = ["FSC certified paper", "Archival print", "Made in the UK", "Free delivery"];
  assert.deepEqual(validateSeoClaims({ description: "FSC certified archival print, made in the UK with free delivery." }, source), []);
  assert.ok(validateSeoClaims({ title: "Organic vegan Kingfisher print" }, { ...source, approvedStatements: ["Organic paper"] }).some((issue) => issue.code === "claim_environment"), "One supported adjective cannot authorise another unsupported assertion in the same claim class.");
});

test("PP047 negative and uncertain brief evidence cannot authorise positive claims", () => {
  for (const statement of ["Not FSC certified", "FSC unverified", "Not cotton paper", "Recycled paper to confirm", "Is the paper archival?"]) {
    const source = facts(); source.approvedStatements = [statement];
    const title = statement.includes("FSC") ? "FSC certified Kingfisher print" : statement.includes("cotton") ? "Cotton paper Kingfisher print" : statement.includes("Recycled") ? "Recycled paper Kingfisher print" : "Archival Kingfisher print";
    assert.ok(validateSeoClaims({ title }, source).length > 0, statement);
  }
});

test("PP047 unsupported size and digital/physical promises remain distinct field blockers", () => {
  const source = facts();
  assert.ok(validateSeoClaims({ title: "A3 Kingfisher print" }, source).some((issue) => issue.code === "claim_size"));
  assert.deepEqual(validateSeoClaims({ title: "A4 Kingfisher print" }, source), []);
  assert.ok(validateSeoClaims({ title: "Kingfisher instant digital download" }, source).some((issue) => issue.code === "claim_digital_delivery"));
  const digital: SeoAiFacts = { ...source, product: { ...source.product!, type: "digital" }, variants: [] };
  assert.ok(validateSeoClaims({ description: "A physical print shipped to your home" }, digital).some((issue) => issue.code === "claim_physical_fulfilment"));
  const tagIssues = validateSeoClaims({ tags: ["bird art", "frame included"] }, source); assert.equal(tagIssues[0].field, "tags"); assert.equal(tagIssues[0].index, 1);
});
