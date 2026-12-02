import type { createListingLibraryService } from "../../lib/listings/service";

type Service = ReturnType<typeof createListingLibraryService>;
const holder = globalThis as typeof globalThis & { __peppypressListingEditorFixture?: Service };
export function setFixtureListingLibraryService(service: Service) { holder.__peppypressListingEditorFixture = service; }
export function getListingLibraryService(): Service {
  if (!holder.__peppypressListingEditorFixture) throw new Error("Install the isolated listing editor fixture first.");
  return holder.__peppypressListingEditorFixture;
}
