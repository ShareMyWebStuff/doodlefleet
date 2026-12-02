import "server-only";

import sharp from "sharp";
import { renderPreparedMockup, MockupRenderError, type PreparedMockupInput, type MockupPreview } from "@/lib/mockups/renderer";
import { scenePaperRatioMatches } from "@/lib/scenes/settings";
import { validatePrintOutput } from "@/lib/prints/renderer";

export const SCENE_RENDERER_VERSION = `scene-v1-sharp-${sharp.versions.sharp}-vips-${sharp.versions.vips}`;
export const SCENE_MAX_BYTES = 32 * 1024 * 1024;
export class SceneRenderError extends Error {
  constructor(message = "This scene could not be rendered from its exact saved template and approved print files. Check the frame assignments and retry.") { super(message); this.name = "SceneRenderError"; }
}
export async function renderSceneArtwork(configuration: PreparedMockupInput): Promise<MockupPreview> {
  try {
    for (const opening of configuration.openings) {
      const bytes = configuration.papers[opening.id];
      if (!Buffer.isBuffer(bytes) || bytes.length < 3) throw new SceneRenderError(`${opening.name}: select an approved print file for this opening.`);
      const png = bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
      const paper = await validatePrintOutput(bytes, png ? "image/png" : "image/jpeg");
      if (!scenePaperRatioMatches(opening.ratio, paper.width, paper.height)) throw new SceneRenderError(`${opening.name}: the approved print's paper ratio does not match the saved opening. Prepare and approve a matching print; scene rendering preserves its entire border and crop.`);
    }
    return await renderPreparedMockup(configuration, { maxEdge: 2400, maximumBytes: SCENE_MAX_BYTES });
  } catch (error) {
    if (error instanceof SceneRenderError) throw error;
    if (error instanceof MockupRenderError) throw new SceneRenderError(error.message);
    throw new SceneRenderError();
  }
}
