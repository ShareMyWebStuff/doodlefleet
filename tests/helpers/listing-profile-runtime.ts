import type { createListingProfileService } from "../../lib/listing-profiles/service";

type Service = ReturnType<typeof createListingProfileService>;
const holder = globalThis as typeof globalThis & { __doodlefleetListingProfileFixture?: Service };
export function setFixtureListingProfileService(service: Service) { holder.__doodlefleetListingProfileFixture = service; }
export function getListingProfileService(): Service {
  if (!holder.__doodlefleetListingProfileFixture) throw new Error("Install the isolated listing profile fixture first.");
  return holder.__doodlefleetListingProfileFixture;
}
