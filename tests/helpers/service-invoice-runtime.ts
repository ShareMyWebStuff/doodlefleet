import type { createServiceInvoiceService } from "../../lib/service-invoices/service";
let service: ReturnType<typeof createServiceInvoiceService> | null = null;
export function installServiceInvoiceFixture(value: NonNullable<typeof service>) { service = value; }
export function getServiceInvoiceService() { if (!service) throw new Error("Install the isolated service invoice fixture."); return service; }
