import type { createMockupService } from "../../lib/mockups/service";

type MockupService = ReturnType<typeof createMockupService>;
const holder = globalThis as typeof globalThis & { __doodlefleetMockupFixture?: MockupService };
export function setFixtureMockupService(service: MockupService) { holder.__doodlefleetMockupFixture = service; }
export function getMockupService(): MockupService {
  if (!holder.__doodlefleetMockupFixture) throw new Error("The isolated mockup fixture is not configured.");
  return holder.__doodlefleetMockupFixture;
}
