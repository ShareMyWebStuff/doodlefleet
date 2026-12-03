import "server-only";
import { getDatabase } from "@/lib/db";
import { createOrderRefundService } from "./service";

export function getOrderRefundService() { return createOrderRefundService({ database: getDatabase() }); }
