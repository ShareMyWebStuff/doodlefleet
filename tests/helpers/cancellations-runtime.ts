import type { createOrderCancellationService } from "../../lib/order-cancellations/service";
import type { createOrderRefundService } from "../../lib/order-refunds/service";

let fixture: { cancellations: ReturnType<typeof createOrderCancellationService>; refunds: ReturnType<typeof createOrderRefundService> } | null = null;
export function setFixtureCancellations(value: NonNullable<typeof fixture>) { fixture = value; }
export function getOrderCancellationService() { if (!fixture) throw new Error("Install the local order cancellation fixture."); return fixture.cancellations; }
export function getOrderRefundService() { if (!fixture) throw new Error("Install the local financial ledger fixture."); return fixture.refunds; }
