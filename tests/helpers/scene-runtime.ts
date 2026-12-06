import type { createSceneService } from "../../lib/scenes/service";
import type { createRenderJobService } from "../../lib/render-jobs/service";

type SceneService = ReturnType<typeof createSceneService>;
type RenderService = ReturnType<typeof createRenderJobService>;
const holder = globalThis as typeof globalThis & { __doodlefleetSceneFixture?: SceneService; __doodlefleetSceneRenderFixture?: RenderService };
export function setFixtureSceneService(scene: SceneService, render: RenderService) { holder.__doodlefleetSceneFixture = scene; holder.__doodlefleetSceneRenderFixture = render; }
export function getSceneService(): SceneService { if (!holder.__doodlefleetSceneFixture) throw new Error("Install the private scene fixture first."); return holder.__doodlefleetSceneFixture; }
export function getRenderJobService(): RenderService { if (!holder.__doodlefleetSceneRenderFixture) throw new Error("Install the scene job fixture first."); return holder.__doodlefleetSceneRenderFixture; }
