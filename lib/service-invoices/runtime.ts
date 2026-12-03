import "server-only";
import { getDatabase } from "@/lib/db";
import { createServiceInvoiceService } from "@/lib/service-invoices/service";

export function getServiceInvoiceService() {
  return createServiceInvoiceService({ database: getDatabase() });
}
