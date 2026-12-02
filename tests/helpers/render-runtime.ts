import type { createRenderJobService } from "../../lib/render-jobs/service";

type FixtureRenderService = ReturnType<typeof createRenderJobService>;
const holder = globalThis as typeof globalThis & { __peppypressRenderFixture?: FixtureRenderService };
export function setFixtureRenderService(service: FixtureRenderService) { holder.__peppypressRenderFixture = service; }
export function getRenderJobService(): FixtureRenderService {
  if (!holder.__peppypressRenderFixture) throw new Error("The isolated render fixture is not configured.");
  return holder.__peppypressRenderFixture;
}
