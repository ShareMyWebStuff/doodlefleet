import "server-only";
import { getDatabase } from "@/lib/db";
import { createTransactionService } from "./service";
export function getTransactionService() { return createTransactionService({ database: getDatabase() }); }
