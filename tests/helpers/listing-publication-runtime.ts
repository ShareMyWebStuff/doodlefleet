import type { createListingPublicationService } from "../../lib/listing-publication/service";

type Service = ReturnType<typeof createListingPublicationService>;
const holder = globalThis as typeof globalThis & { __doodlefleetListingPublicationFixture?: Service };
export function setFixtureListingPublicationService(service: Service) { holder.__doodlefleetListingPublicationFixture = service; }
export function getListingPublicationService(): Service {
  if (!holder.__doodlefleetListingPublicationFixture) throw new Error("Install the isolated listing publication fixture first.");
  return holder.__doodlefleetListingPublicationFixture;
}
