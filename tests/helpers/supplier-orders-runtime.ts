import type { createSupplierOrderService } from "../../lib/supplier-orders/service";
import type { createSupplierArtworkDelivery } from "../../lib/supplier-orders/artwork";
let service: ReturnType<typeof createSupplierOrderService> | undefined;
let delivery: ReturnType<typeof createSupplierArtworkDelivery> | undefined;
export function setFixtureSupplierOrders(input: { service: ReturnType<typeof createSupplierOrderService>; delivery: ReturnType<typeof createSupplierArtworkDelivery> }) { service = input.service; delivery = input.delivery; }
export function getSupplierOrderService() { if (!service) throw new Error("Install the local supplier order fixture."); return service; }
export function getSupplierArtworkDelivery() { if (!delivery) throw new Error("Install the local supplier artwork fixture."); return delivery; }
