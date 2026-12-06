import type { createArtworkService } from "../../lib/artwork/service";

export type FixtureArtworkService = ReturnType<typeof createArtworkService>;
const holder = globalThis as typeof globalThis & { __doodlefleetArtworkFixture?: FixtureArtworkService };
export function setFixtureArtworkService(service: FixtureArtworkService) { holder.__doodlefleetArtworkFixture = service; }
export function getArtworkService(): FixtureArtworkService {
  if (!holder.__doodlefleetArtworkFixture) throw new Error("The isolated artwork fixture is not configured.");
  return holder.__doodlefleetArtworkFixture;
}
