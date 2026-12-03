import type { createTransactionService } from "../../lib/transactions/service";
let fixture: ReturnType<typeof createTransactionService> | null = null;
export function setFixtureTransactions(value: NonNullable<typeof fixture>) { fixture = value; }
export function getTransactionService() { if (!fixture) throw new Error("Install the local reconciliation fixture service."); return fixture; }
