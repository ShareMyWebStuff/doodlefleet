import type { createListingPublicationService } from "../../lib/listing-publication/service";

type Service = ReturnType<typeof createListingPublicationService>;
const holder = globalThis as typeof globalThis & { __peppypressListingPublicationFixture?: Service };
export function setFixtureListingPublicationService(service: Service) { holder.__peppypressListingPublicationFixture = service; }
export function getListingPublicationService(): Service {
  if (!holder.__peppypressListingPublicationFixture) throw new Error("Install the isolated listing publication fixture first.");
  return holder.__peppypressListingPublicationFixture;
}
