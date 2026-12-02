import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { createArtworkService } from "../../lib/artwork/service";
import { createPersonalisationService } from "../../lib/personalisation/service";
import { PERSONALISATION_FONTS } from "../../lib/personalisation/text";
import { personalisationHash } from "../../lib/personalisation/policy";
import { createProductService } from "../../lib/products/service";
import { normalizeSku, normalizeVariantOptions, productHash, type ProductType } from "../../lib/products/policy";
import { approvedPersonalisationMediaBaseline } from "./personalisation-fixtures";
import type { SceneFixtureContext } from "./scene-fixtures";

export async function catalogueArtwork(context: SceneFixtureContext, title = "Kingfisher") {
  const { database, store, actor, workspaceId, now } = context;
  const bytes = await sharp(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="300" height="375"><rect width="300" height="375" fill="#f7f1e7"/><path d="M25 290h250" stroke="#6b4d39" stroke-width="10"/><path d="M90 270V160l45-65 75 35-50 45v95z" fill="#197d9c"/><path d="M135 175l50 30-25 65h-25z" fill="#d57d39"/><circle cx="157" cy="128" r="5" fill="#16212a"/></svg>')).png().toBuffer();
  const artwork = createArtworkService({ database, storage: store.storage, now }); const started = await artwork.beginUpload(actor, workspaceId, { requestKey: randomUUID(), title, filename: title + ".png", contentType: "image/png", byteSize: bytes.length }); store.upload(started.upload.url, bytes); const version = await artwork.completeUpload(actor, workspaceId, started.artworkId, { uploadId: started.uploadId }); return { artworkId: started.artworkId, version, bytes };
}

/** Genuine PP020 rows before the later shared SKU registry exists. */
export async function legacyCatalogueProduct(context: SceneFixtureContext, input: { name: string; artworkId: string; type?: ProductType; variants: { sku: string; size?: string; frame?: string; finish?: string; status?: "draft" | "active" }[] }) {
  const { database, actor, workspaceId, now } = context; const person = await database.user.findUniqueOrThrow({ where: { id: actor.id }, select: { name: true } }); const productId = randomUUID(); const at = now?.() ?? new Date(); const type = input.type ?? "physical";
  await database.$executeRaw`INSERT INTO products (id,workspace_id,source_artwork_id,name,type,request_key,request_fingerprint,creator_id,creator_name,created_at,updated_at) VALUES (${productId}::uuid,${workspaceId},${input.artworkId},${input.name},${type},${randomUUID()}::uuid,${productHash({ name: input.name, type, artworkId: input.artworkId })},${actor.id},${person.name},${at},${at})`;
  await database.$executeRaw`INSERT INTO product_events (id,workspace_id,product_id,event,details,actor_id,actor_name,created_at) VALUES (${randomUUID()}::uuid,${workspaceId},${productId}::uuid,'created',${JSON.stringify({ name: input.name, type, sourceArtworkId: input.artworkId })}::jsonb,${actor.id},${person.name},${at})`;
  for (const value of input.variants) { const variantId = randomUUID(); const sku = normalizeSku(value.sku); const options = normalizeVariantOptions({ size: value.size, frame: value.frame, finish: value.finish }, type); const status = value.status ?? "active"; await database.$executeRaw`INSERT INTO product_variants (id,product_id,workspace_id,sku,size,frame,finish,combination_key,status,request_key,request_fingerprint,creator_id,creator_name,created_at,updated_at) VALUES (${variantId}::uuid,${productId}::uuid,${workspaceId},${sku},${options.size},${options.frame},${options.finish},${options.combinationKey},${status},${randomUUID()}::uuid,${productHash({ sku, ...options, status })},${actor.id},${person.name},${at},${at})`; await database.$executeRaw`INSERT INTO product_events (id,workspace_id,product_id,variant_id,event,details,actor_id,actor_name,created_at) VALUES (${randomUUID()}::uuid,${workspaceId},${productId}::uuid,${variantId}::uuid,'variant_added',${JSON.stringify({ sku, ...options, status })}::jsonb,${actor.id},${person.name},${at})`; }
  return createProductService({ database, now }).getProduct(actor, workspaceId, productId);
}

/** Preserve a real approved PP019 design and its prior media/print chain. */
export async function approvedProductBaseline(context: SceneFixtureContext) {
  const { database, store, actor, workspaceId, now } = context;
  const existing = await approvedPersonalisationMediaBaseline(context);
  const personalisation = createPersonalisationService({ database, storage: store.storage, now });
  let design = await personalisation.create(actor, workspaceId, { listingId: existing.listing.id, printApprovalId: existing.print.approvalId, field: { id: "child-name", label: "Child's name", bounds: { x: 40, y: 260, width: 220, height: 70 }, fontId: "geist", fontSize: 24, minFontSize: 14, lineHeight: 1.2, color: "#000000", align: "center", maxLength: 24, multiline: false, required: true, overflow: "reject", sampleText: "Élodie-Rose" }, policy: { buyerApprovalRequired: true, revisionAllowance: 1, reminderHours: 48, reminderReference: "proof_sent" } });
  assert.equal((await personalisation.preview(actor, workspaceId, design.template.id, { revision: design.current.number })).valid, true);
  design = await personalisation.get(actor, workspaceId, design.template.id);
  const proof = design.current.preview!; const taskId = randomUUID(); const requestId = randomUUID(); const at = now?.() ?? new Date(); const person = await database.user.findUniqueOrThrow({ where: { id: actor.id }, select: { name: true } }); const font = PERSONALISATION_FONTS.find((font) => font.id === design.current.field.fontId)!; const snapshot = { field: design.current.field, policy: design.current.policy, print: design.current.print, preview: { id: proof.id, sha256: proof.sha256, width: proof.width, height: proof.height, rendererVersion: proof.rendererVersion, metrics: proof.metrics }, font: { id: font.id, name: font.name, sha256: font.sha256, license: font.license }, previous: null };
  // Keep this real PP019 schema boundary. Contemporary PP005 repositories now
  // require supplier columns, so write the genuine old approval/audit columns
  // against their original guards using the actual successful rendered proof.
  await database.$executeRaw`INSERT INTO workspace_tasks (id,workspace_id,listing_id,creator_id,assignee_id,checklist_source_id,kind,title,expected_evidence,evidence_required,due_date,status,version) VALUES (${taskId},${workspaceId},${existing.listing.id},${actor.id},${actor.id},'PP005','approval','Review existing personalisation','Explicit design and proof-policy consent',true,'2026-12-04','completed',2)`;
  await database.$executeRaw`INSERT INTO approval_requests (id,workspace_id,listing_id,title_version,subject_kind,subject_snapshot,personalisation_revision_id,personalisation_preview_id,submitted_title,requester_id,requester_name,approver_id,approver_name,due_date,change_summary,status,decision_actor_id,decision_actor_name,decision_at,decision_reason,task_id) VALUES (${requestId},${workspaceId},${existing.listing.id},1,'personalisation',${JSON.stringify(snapshot)}::jsonb,${design.current.id}::uuid,${proof.id}::uuid,${existing.listing.title},${actor.id},${person.name},${actor.id},${person.name},'2026-12-04','Existing design review','approved',${actor.id},${person.name},${at},'Retain this approved design and policy',${taskId})`;
  await database.$executeRaw`INSERT INTO personalisation_versions (id,template_id,workspace_id,number,revision_id,preview_id,approval_request_id,snapshot,snapshot_hash,effective_at,actor_id,actor_name,created_at) VALUES (${randomUUID()}::uuid,${design.template.id}::uuid,${workspaceId},1,${design.current.id}::uuid,${proof.id}::uuid,${requestId},${JSON.stringify(snapshot)}::jsonb,${personalisationHash(snapshot)},${at},${actor.id},${person.name},${at})`;
  await database.$executeRaw`INSERT INTO approval_events (id,approval_request_id,actor_id,actor_name,event,details,created_at) VALUES (${randomUUID()},${requestId},${actor.id},${person.name},'requested',${JSON.stringify({ personalisationRevision: design.current.number, approverId: actor.id })}::jsonb,${at}),(${randomUUID()},${requestId},${actor.id},${person.name},'approved','{"reason":"Retain this approved design and policy"}'::jsonb,${at})`;
  await database.$executeRaw`INSERT INTO workspace_task_completions (id,task_id,task_version,actor_id,actor_name,evidence,created_at) VALUES (${randomUUID()},${taskId},2,${actor.id},${person.name},'Approved existing personalisation design and policy',${at})`;
  const retained = await personalisation.get(actor, workspaceId, design.template.id); assert.equal(retained.versions.length, 1);
  return { ...existing, personalisation, design: retained, proof: await personalisation.previewFile(actor, workspaceId, design.template.id, { revision: retained.current.number }) };
}
