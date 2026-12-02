import "server-only";
import type { PrismaClient } from "@/generated/prisma/client";
import { getDatabase } from "@/lib/db";
import { getEtsyConnectionService } from "@/lib/etsy/runtime";
import { createEtsySyncService } from "@/lib/etsy-sync/service";
import { createEtsySyncWorker } from "@/lib/etsy-sync/worker";
import type { EtsySyncWithSession } from "@/lib/etsy-sync/policy";
const withSession:EtsySyncWithSession=(actor,workspaceId,shopId,expected,work,guard)=>getEtsyConnectionService().withSyncSession(actor,workspaceId,shopId,expected,work,guard);
export function getEtsySyncService(){return createEtsySyncService({database:getDatabase(),withSession,checkConnection:(actor,workspaceId,shopId)=>getEtsyConnectionService().assertSyncAllowed(actor,workspaceId,shopId)});}
export function getEtsySyncWorker(configuration:{database?:PrismaClient}={}){return createEtsySyncWorker({database:configuration.database??getDatabase(),withSession});}
