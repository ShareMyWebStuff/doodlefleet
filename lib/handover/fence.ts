import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { assertNotRestoreTarget } from "@/lib/restore/isolation";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
/** A service closure pauses all connections in this workspace. Other
 * workspaces keep their independent credentials, memberships and jobs. */
export async function assertHandoverConnectionOpen(tx:Prisma.TransactionClient,wid:string,_connectionId?:string){
 await assertNotRestoreTarget(tx);
 void _connectionId;
 const tables=await tx.$queryRaw<{present:boolean}[]>`SELECT to_regclass('public.handover_closures') IS NOT NULL AS present`;
 if(!tables[0]?.present)return;
 if(await tx.handoverClosure.findUnique({where:{workspaceId:wid},select:{id:true}}))throw new WorkspaceAccessError(409,"This workspace's service handover is closing or closed. Its connections and external jobs are paused.");
}
