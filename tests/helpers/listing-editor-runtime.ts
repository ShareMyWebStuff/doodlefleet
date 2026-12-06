import type { createListingLibraryService } from "../../lib/listings/service";

type Service = ReturnType<typeof createListingLibraryService>;
const holder = globalThis as typeof globalThis & { __doodlefleetListingEditorFixture?: Service };
export function setFixtureListingLibraryService(service: Service) { holder.__doodlefleetListingEditorFixture = service; }
export function getListingLibraryService(): Service {
  if (!holder.__doodlefleetListingEditorFixture) throw new Error("Install the isolated listing editor fixture first.");
  return holder.__doodlefleetListingEditorFixture;
}
