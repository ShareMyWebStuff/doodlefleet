import type { createRenderJobService } from "../../lib/render-jobs/service";

type FixtureRenderService = ReturnType<typeof createRenderJobService>;
const holder = globalThis as typeof globalThis & { __doodlefleetRenderFixture?: FixtureRenderService };
export function setFixtureRenderService(service: FixtureRenderService) { holder.__doodlefleetRenderFixture = service; }
export function getRenderJobService(): FixtureRenderService {
  if (!holder.__doodlefleetRenderFixture) throw new Error("The isolated render fixture is not configured.");
  return holder.__doodlefleetRenderFixture;
}
