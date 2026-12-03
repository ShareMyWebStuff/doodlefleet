import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { resolvePersonalWorkspace } from "../lib/data/workspaces";
import { createHandoverService } from "../lib/handover/service";
import { renderFixtureStorage } from "./helpers/render-storage";
import { createTestDatabase } from "./helpers/database";

test("PP043 immutable packages and durable closure retain one safe result",{timeout:180_000},async t=>{
 const db=await createTestDatabase();t.after(()=>db.close());
 const actor=await db.prisma.user.create({data:{id:randomUUID(),name:"Handover guard merchant",email:`handover-guards-${randomUUID()}@example.test`,role:"seller",emailVerified:true,banned:false}}),workspace=await resolvePersonalWorkspace(db.prisma,actor),at=new Date("2026-12-03T12:00:00Z");
 let failAccess=true;const service=createHandoverService({database:db.prisma,storage:renderFixtureStorage().storage,now:()=>at,beforeClosureStep:async step=>{if(step.kind==="access"&&failAccess)throw new Error("Fixture local revocation unavailable.");}});
 const created=await service.create(actor,workspace.id,{title:"Minimal merchant handover",recipientId:actor.id,versionIds:[],caseIds:[],expiresHours:24,confirmed:true,requestKey:randomUUID()});assert.ok(created.downloadToken);const initial=await db.prisma.handoverPackage.findUniqueOrThrow({where:{id:created.handover.id}});
 await t.test("raw writes cannot change retained bytes, manifest, recipient or checksum",async()=>{
  await assert.rejects(db.prisma.$transaction(async tx=>{await tx.$executeRaw`SELECT set_config('peppypress.handover_workspace',${workspace.id},true),set_config('peppypress.handover_actor',${actor.id},true)`;await tx.handoverPackage.update({where:{id:initial.id},data:{sha256:"a".repeat(64)}});}),/immutable/u);
  await assert.rejects(db.prisma.handoverPackage.delete({where:{id:initial.id}}));
  assert.deepEqual(await db.prisma.handoverPackage.findUniqueOrThrow({where:{id:initial.id}}),initial);
 });
 await t.test("a failed final access step expires links immediately and retries to one completed closure",async()=>{
  const preview=await service.closurePreview(actor,workspace.id,initial.id),input={previewFingerprint:preview.fingerprint,connectionIds:[],memberIds:[],dispositions:[],confirmed:true,requestKey:randomUUID()};
  const first=await service.close(actor,workspace.id,initial.id,input);assert.equal(first.status,"closing");assert.equal(first.closure?.steps.find(step=>step.kind==="access")?.status,"failed");
  assert.deepEqual((await service.closurePreview(actor,workspace.id,initial.id)).dispositions,[]);
  await assert.rejects(service.download(actor,created.downloadToken!),error=>error instanceof Error&&"status"in error&&Number(error.status)===410);
  failAccess=false;const completed=await service.close(actor,workspace.id,initial.id,input),again=await service.close(actor,workspace.id,initial.id,{...input,requestKey:randomUUID()});assert.equal(completed.status,"closed");assert.equal(again.closure?.id,completed.closure?.id);assert.equal(await db.prisma.handoverClosure.count({where:{workspaceId:workspace.id}}),1);assert.equal(await db.prisma.governanceAudit.count({where:{workspaceId:workspace.id,action:"handover_closure_completed"}}),1);
 });
 await t.test("closed workspace credentials cannot be restored by a late raw provider response",async()=>{
  await assert.rejects(db.prisma.supplierAccountConnection.create({data:{workspaceId:workspace.id,accountReference:"Late closed-workspace response",status:"pending"}}),/service handover closed/u);
  const other=await db.prisma.user.create({data:{id:randomUUID(),name:"Independent merchant",email:`handover-other-${randomUUID()}@example.test`,role:"seller",emailVerified:true,banned:false}}),otherWorkspace=await resolvePersonalWorkspace(db.prisma,other);
  const connection=await db.prisma.supplierAccountConnection.create({data:{workspaceId:otherWorkspace.id,accountReference:"Independent workspace",status:"pending"}});assert.equal(connection.status,"pending");
 });
 await t.test("all active Etsy consent stages lose staging credentials on closure",async()=>{
  const owner=await db.prisma.user.create({data:{id:randomUUID(),name:"Etsy handover merchant",email:`etsy-handover-${randomUUID()}@example.test`,role:"seller",emailVerified:true,banned:false}}),ownWorkspace=await resolvePersonalWorkspace(db.prisma,owner);
  const shop=await db.prisma.shop.create({data:{id:randomUUID(),workspaceId:ownWorkspace.id,ownerId:owner.id,name:"Consent fixture shop"}});
  await db.prisma.etsyShopConnection.create({data:{workspaceId:ownWorkspace.id,shopId:shop.id,generation:1}});
  for(const status of ["pending","processing","candidate","confirming"]){const candidate=status==="candidate"||status==="confirming";await db.prisma.etsyOAuthAttempt.create({data:{workspaceId:ownWorkspace.id,shopId:shop.id,actorId:owner.id,sessionHash:"1".repeat(64),stateHash:randomUUID().replaceAll("-","").repeat(2),appFingerprint:"2".repeat(64),generation:1,status,createdAt:at,expiresAt:new Date(at.getTime()+60*60_000),encryptedVerifier:candidate?null:"private-staging-verifier",encryptedCandidateTokens:candidate?"private-staging-credential":null,consumedAt:candidate?at:null,discoveredShopId:candidate?"123":null,discoveredShopName:candidate?"Consent fixture shop":null,discoveredUserId:candidate?"456":null,healthCheckedAt:candidate?at:null}});}
  const pack=await service.create(owner,ownWorkspace.id,{title:"Etsy consent cleanup",recipientId:owner.id,versionIds:[],caseIds:[],expiresHours:24,confirmed:true,requestKey:randomUUID()}),preview=await service.closurePreview(owner,ownWorkspace.id,pack.handover.id);
  const closed=await service.close(owner,ownWorkspace.id,pack.handover.id,{previewFingerprint:preview.fingerprint,connectionIds:preview.connections.map(row=>row.id),memberIds:[],dispositions:[],confirmed:true,requestKey:randomUUID()});assert.equal(closed.status,"closed");
  const attempts=await db.prisma.etsyOAuthAttempt.findMany({where:{workspaceId:ownWorkspace.id}});assert.equal(attempts.length,4);for(const attempt of attempts){assert.equal(attempt.status,"cancelled");assert.equal(attempt.encryptedVerifier,null);assert.equal(attempt.encryptedCandidateTokens,null);}
 });
 await t.test("the Owner cannot renew an export whose original grant expired, was revoked or replaced",async()=>{
  const owner=await db.prisma.user.create({data:{id:randomUUID(),name:"Grant recovery merchant",email:`grant-owner-${randomUUID()}@example.test`,role:"seller",emailVerified:true,banned:false}}),operator=await db.prisma.user.create({data:{id:randomUUID(),name:"Authorised export Operator",email:`grant-operator-${randomUUID()}@example.test`,role:"seller",emailVerified:true,banned:false}}),ownWorkspace=await resolvePersonalWorkspace(db.prisma,owner);
  await db.prisma.workspaceMembership.create({data:{workspaceId:ownWorkspace.id,userId:operator.id,role:"operator"}});
  const grants=await service.grant(owner,ownWorkspace.id,{userId:operator.id,expiresAt:new Date(at.getTime()+3_600_000).toISOString(),reason:"Explicitly delegated fixture export.",confirmed:true,requestKey:randomUUID()}),grant=grants.grants.find(row=>row.userId===operator.id);assert.ok(grant);
  const selection={title:"Delegated export recovery",recipientId:owner.id,versionIds:[],caseIds:[],expiresHours:24,confirmed:true,requestKey:randomUUID()},pack=await service.create(operator,ownWorkspace.id,selection),renewal={expiresHours:24,confirmed:true,requestKey:randomUUID()};
  const valid=await service.issueLink(owner,ownWorkspace.id,pack.handover.id,renewal);assert.ok(valid.downloadToken);assert.ok((await service.download(owner,valid.downloadToken)).bytes.length>0);
  const retained=await db.prisma.handoverPackage.findUniqueOrThrow({where:{id:pack.handover.id}}),renewals=await db.prisma.governanceAudit.count({where:{workspaceId:ownWorkspace.id,action:"handover_link_replaced"}}),unavailable=(error:unknown)=>error instanceof Error&&"status"in error&&Number(error.status)===409&&/owner must review.*generate a new package/u.test(error.message);
  const later=createHandoverService({database:db.prisma,storage:renderFixtureStorage().storage,now:()=>new Date(at.getTime()+2*3_600_000)});
  await assert.rejects(later.issueLink(owner,ownWorkspace.id,pack.handover.id,{...renewal,requestKey:randomUUID()}),unavailable);
  await service.revokeGrant(owner,ownWorkspace.id,{grantId:grant.id,reason:"The delegated export authority has ended.",requestKey:randomUUID()});
  await assert.rejects(service.issueLink(owner,ownWorkspace.id,pack.handover.id,{...renewal,requestKey:randomUUID()}),unavailable);
  await assert.rejects(service.download(owner,valid.downloadToken),/original handover authority/u);
  await service.grant(owner,ownWorkspace.id,{userId:operator.id,expiresAt:new Date(at.getTime()+3_600_000).toISOString(),reason:"A separate new delegation does not transfer an existing export.",confirmed:true,requestKey:randomUUID()});
  await assert.rejects(service.issueLink(owner,ownWorkspace.id,pack.handover.id,{...renewal,requestKey:randomUUID()}),unavailable);
  assert.deepEqual(await db.prisma.handoverPackage.findUniqueOrThrow({where:{id:pack.handover.id}}),retained);assert.equal(await db.prisma.governanceAudit.count({where:{workspaceId:ownWorkspace.id,action:"handover_link_replaced"}}),renewals);
  const replacement=await service.create(owner,ownWorkspace.id,{...selection,requestKey:randomUUID()});assert.ok(replacement.downloadToken);assert.notEqual(replacement.handover.id,pack.handover.id);assert.ok((await service.download(owner,replacement.downloadToken)).bytes.length>0);
 });
});
