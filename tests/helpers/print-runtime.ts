import type { createPrintService } from "../../lib/prints/service";

type PrintService = ReturnType<typeof createPrintService>;
const holder = globalThis as typeof globalThis & { __peppypressPrintFixture?: PrintService };
export function setFixturePrintService(service: PrintService) { holder.__peppypressPrintFixture = service; }
export function getPrintService(): PrintService {
  if (!holder.__peppypressPrintFixture) throw new Error("The isolated print fixture is not configured.");
  return holder.__peppypressPrintFixture;
}
