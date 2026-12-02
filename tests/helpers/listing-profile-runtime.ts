import type { createListingProfileService } from "../../lib/listing-profiles/service";

type Service = ReturnType<typeof createListingProfileService>;
const holder = globalThis as typeof globalThis & { __peppypressListingProfileFixture?: Service };
export function setFixtureListingProfileService(service: Service) { holder.__peppypressListingProfileFixture = service; }
export function getListingProfileService(): Service {
  if (!holder.__peppypressListingProfileFixture) throw new Error("Install the isolated listing profile fixture first.");
  return holder.__peppypressListingProfileFixture;
}
