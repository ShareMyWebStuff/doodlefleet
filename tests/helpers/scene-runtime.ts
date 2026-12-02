import type { createSceneService } from "../../lib/scenes/service";
import type { createRenderJobService } from "../../lib/render-jobs/service";

type SceneService = ReturnType<typeof createSceneService>;
type RenderService = ReturnType<typeof createRenderJobService>;
const holder = globalThis as typeof globalThis & { __peppypressSceneFixture?: SceneService; __peppypressSceneRenderFixture?: RenderService };
export function setFixtureSceneService(scene: SceneService, render: RenderService) { holder.__peppypressSceneFixture = scene; holder.__peppypressSceneRenderFixture = render; }
export function getSceneService(): SceneService { if (!holder.__peppypressSceneFixture) throw new Error("Install the private scene fixture first."); return holder.__peppypressSceneFixture; }
export function getRenderJobService(): RenderService { if (!holder.__peppypressSceneRenderFixture) throw new Error("Install the scene job fixture first."); return holder.__peppypressSceneRenderFixture; }
