import "server-only";
import { getDatabase } from "@/lib/db";
import { createR2ArtworkStorage } from "@/lib/artwork/storage";
import { createSupplierOrderService } from "./service";
import { createSupplierOrderWorker } from "./worker";
import { createSupplierArtworkDelivery } from "./artwork";
import type { PrismaClient } from "@/generated/prisma/client";
import type { ArtworkStorage } from "@/lib/artwork/storage";
export function getSupplierOrderService(){return createSupplierOrderService({database:getDatabase()});}
export function getSupplierArtworkDelivery(){return createSupplierArtworkDelivery({database:getDatabase(),storage:createR2ArtworkStorage()});}
export function getSupplierOrderWorker(configuration:{database?:PrismaClient;storage?:ArtworkStorage}={}){return createSupplierOrderWorker({database:configuration.database??getDatabase(),storage:configuration.storage??createR2ArtworkStorage()});}
