import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { createTestDatabase } from "./helpers/database";
import { resolvePersonalWorkspace } from "../lib/data/workspaces";
import { appendGovernanceAudit, governanceContext } from "../lib/governance/audit";
import { createGovernanceService } from "../lib/governance/service";
import { renderFixtureStorage } from "./helpers/render-storage";

test("PP042 immutable audit facts preserve UTC across BST and cannot replay as another action",{timeout:180_000},async t=>{
 const db=await createTestDatabase();t.after(()=>db.close());
 const actor=await db.prisma.user.create({data:{id:randomUUID(),email:`governance-${randomUUID()}@example.test`,name:"Audit guard owner",role:"seller",emailVerified:true,banned:false}}),workspace=await resolvePersonalWorkspace(db.prisma,actor),at=new Date("2027-04-01T12:00:00.000Z"),requestKey=randomUUID();
 const input={workspaceId:workspace.id,actor,action:"sensitive_action_confirmed",subjectType:"workspace",subjectId:workspace.id,version:"1",outcome:"confirmed" as const,at,requestKey};
 let eventId="";
 await t.test("transaction-local UTC preserves the exact server time during British summer time",async()=>{
  await db.prisma.$transaction(async tx=>{await tx.$executeRaw`SELECT set_config('TimeZone','Europe/London',true)`;const row=await appendGovernanceAudit(tx,input);assert.ok(row);assert.equal(row.createdAt.toISOString(),at.toISOString());eventId=row.id;const replay=await appendGovernanceAudit(tx,input);assert.equal(replay?.id,row.id);});
  const service=createGovernanceService({database:db.prisma,storage:renderFixtureStorage().storage,now:()=>at}),history=await service.list(actor,workspace.id);const event=history.events.find(e=>e.id===eventId);assert.ok(event);assert.equal(event.createdAt.toISOString(),at.toISOString());assert.equal(event.actorId,actor.id);assert.equal(event.version,"1");assert.equal(event.outcome,"confirmed");
 });
 await t.test("an idempotency key cannot conceal another exact action or version",async()=>{
  for(const patch of [{action:"different_action"},{version:"2"},{outcome:"failed" as const},{subjectId:randomUUID()}])await assert.rejects(db.prisma.$transaction(tx=>appendGovernanceAudit(tx,{...input,...patch})),/another exact action/u);
  assert.equal(await db.prisma.governanceAudit.count({where:{workspaceId:workspace.id}}),1);
 });
 await t.test("raw updates and deletion cannot rewrite the original activity",async()=>{
  await assert.rejects(db.prisma.$transaction(async tx=>{await governanceContext(tx,workspace.id,actor.id,at);await tx.governanceAudit.update({where:{id:eventId},data:{outcome:"failed"}});}));
  await assert.rejects(db.prisma.$transaction(async tx=>{await governanceContext(tx,workspace.id,actor.id,at);await tx.governanceAudit.delete({where:{id:eventId}});}));
  assert.equal((await db.prisma.governanceAudit.findUniqueOrThrow({where:{id:eventId}})).outcome,"confirmed");
 });
});
