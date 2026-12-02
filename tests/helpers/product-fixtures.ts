import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { createArtworkService } from "../../lib/artwork/service";
import { createPersonalisationService } from "../../lib/personalisation/service";
import { createApprovalRepository } from "../../lib/workspaces/approvals";
import { approvedPersonalisationMediaBaseline } from "./personalisation-fixtures";
import type { SceneFixtureContext } from "./scene-fixtures";

export async function catalogueArtwork(context: SceneFixtureContext, title = "Kingfisher") {
  const { database, store, actor, workspaceId, now } = context;
  const bytes = await sharp(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="300" height="375"><rect width="300" height="375" fill="#f7f1e7"/><path d="M25 290h250" stroke="#6b4d39" stroke-width="10"/><path d="M90 270V160l45-65 75 35-50 45v95z" fill="#197d9c"/><path d="M135 175l50 30-25 65h-25z" fill="#d57d39"/><circle cx="157" cy="128" r="5" fill="#16212a"/></svg>')).png().toBuffer();
  const artwork = createArtworkService({ database, storage: store.storage, now }); const started = await artwork.beginUpload(actor, workspaceId, { requestKey: randomUUID(), title, filename: title + ".png", contentType: "image/png", byteSize: bytes.length }); store.upload(started.upload.url, bytes); const version = await artwork.completeUpload(actor, workspaceId, started.artworkId, { uploadId: started.uploadId }); return { artworkId: started.artworkId, version, bytes };
}

/** Preserve a real approved PP019 design and its prior media/print chain. */
export async function approvedProductBaseline(context: SceneFixtureContext) {
  const { database, store, actor, workspaceId, now } = context;
  const existing = await approvedPersonalisationMediaBaseline(context);
  const personalisation = createPersonalisationService({ database, storage: store.storage, now });
  const design = await personalisation.create(actor, workspaceId, { listingId: existing.listing.id, printApprovalId: existing.print.approvalId, field: { id: "child-name", label: "Child's name", bounds: { x: 40, y: 260, width: 220, height: 70 }, fontId: "geist", fontSize: 24, minFontSize: 14, lineHeight: 1.2, color: "#000000", align: "center", maxLength: 24, multiline: false, required: true, overflow: "reject", sampleText: "Élodie-Rose" }, policy: { buyerApprovalRequired: true, revisionAllowance: 1, reminderHours: 48, reminderReference: "proof_sent" } });
  assert.equal((await personalisation.preview(actor, workspaceId, design.template.id, { revision: design.current.number })).valid, true);
  const request = await personalisation.requestApproval(actor, workspaceId, design.template.id, { revision: design.current.number, dueDate: "2026-12-04", changeSummary: "Retain this approved existing personalised print and policy." });
  await createApprovalRepository(database, { now }).decide(actor, workspaceId, request.id, { titleVersion: request.titleVersion, personalisationRevision: request.personalisation!.revision, decision: "approved", reason: "Existing approved design." });
  const retained = await personalisation.get(actor, workspaceId, design.template.id); assert.equal(retained.versions.length, 1);
  return { ...existing, personalisation, design: retained, proof: await personalisation.previewFile(actor, workspaceId, design.template.id, { revision: retained.current.number }) };
}
