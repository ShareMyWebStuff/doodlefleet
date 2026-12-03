import "server-only";
import type { PrismaClient } from "@/generated/prisma/client";
import { getDatabase } from "@/lib/db";
import { getEtsyConnectionService } from "@/lib/etsy/runtime";
import { readEtsyConfiguration } from "@/lib/etsy/config";
import { createEtsyReceiptService } from "@/lib/etsy-receipts/service";
import { createEtsyReceiptWorker } from "@/lib/etsy-receipts/worker";
import type { EtsyReceiptWithSession } from "@/lib/etsy-receipts/policy";
const checkConnection=(actor:Parameters<ReturnType<typeof getEtsyConnectionService>["assertReceiptReadAllowed"]>[0],workspaceId:string,shopId:string)=>getEtsyConnectionService().assertReceiptReadAllowed(actor,workspaceId,shopId);
const withSession:EtsyReceiptWithSession=(actor,workspaceId,shopId,expected,work,guard)=>getEtsyConnectionService().withReceiptSession(actor,workspaceId,shopId,expected,work,guard);
export function getEtsyReceiptService(){return createEtsyReceiptService({database:getDatabase(),checkConnection});}
export function getEtsyReceiptWorker(configuration:{database?:PrismaClient}={}){const config=readEtsyConfiguration();return createEtsyReceiptWorker({database:configuration.database??getDatabase(),checkConnection,withSession,scheduleEnabled:config.deployment.accessLevel!=="disabled"&&config.deployment.approvedScopes.includes("transactions_r")});}
