import "server-only";
import type { PrismaClient } from "@/generated/prisma/client";
import { getDatabase } from "@/lib/db";
import { authOrigin } from "@/lib/env";
import { createOperationalEmailAdapter } from "./delivery";
import { createOperationalAlertService } from "./service";

export function getOperationalAlertService(configuration: { database?: PrismaClient } = {}) {
  return createOperationalAlertService({ database: configuration.database ?? getDatabase(), notificationAdapter: createOperationalEmailAdapter(), baseURL: authOrigin() });
}
export function getOperationalAlertWorker(configuration: { database?: PrismaClient } = {}) {
  const service = getOperationalAlertService(configuration);
  return { runOnce: service.runOnce };
}
