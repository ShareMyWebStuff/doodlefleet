import "server-only";
import type { PrismaClient } from "@/generated/prisma/client";
import { getDatabase } from "@/lib/db";
import { createSupplierTrackingService } from "./service";
import { createSupplierTrackingWorker } from "./worker";
export function getSupplierTrackingService(){return createSupplierTrackingService({database:getDatabase()});}
export function getSupplierTrackingWorker(configuration:{database?:PrismaClient}={}){return createSupplierTrackingWorker({database:configuration.database??getDatabase()});}
