import "server-only";
import type { PrismaClient } from "@/generated/prisma/client";
import { getDatabase } from "@/lib/db";
import { createR2ArtworkStorage, type ArtworkStorage } from "@/lib/artwork/storage";
import { getEtsyConnectionService } from "@/lib/etsy/runtime";
import { createEtsyPublishingService } from "@/lib/etsy-publishing/service";
import { createEtsyPublishingWorker } from "@/lib/etsy-publishing/worker";

export function getEtsyPublishingService(){return createEtsyPublishingService({database:getDatabase(),checkConnection:(actor,workspaceId,shopId)=>getEtsyConnectionService().assertPublishAllowed(actor,workspaceId,shopId)});}
export function getEtsyPublishingWorker(configuration:{database?:PrismaClient;storage?:ArtworkStorage}={}){return createEtsyPublishingWorker({database:configuration.database??getDatabase(),storage:configuration.storage??createR2ArtworkStorage(),withSession:(actor,workspaceId,shopId,expected,work,beforeRequest)=>getEtsyConnectionService().withPublishSession(actor,workspaceId,shopId,expected,work,beforeRequest)});}
