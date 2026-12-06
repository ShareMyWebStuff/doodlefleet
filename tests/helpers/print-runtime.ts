import type { createPrintService } from "../../lib/prints/service";

type PrintService = ReturnType<typeof createPrintService>;
const holder = globalThis as typeof globalThis & { __doodlefleetPrintFixture?: PrintService };
export function setFixturePrintService(service: PrintService) { holder.__doodlefleetPrintFixture = service; }
export function getPrintService(): PrintService {
  if (!holder.__doodlefleetPrintFixture) throw new Error("The isolated print fixture is not configured.");
  return holder.__doodlefleetPrintFixture;
}
