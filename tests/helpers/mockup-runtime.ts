import type { createMockupService } from "../../lib/mockups/service";

type MockupService = ReturnType<typeof createMockupService>;
const holder = globalThis as typeof globalThis & { __peppypressMockupFixture?: MockupService };
export function setFixtureMockupService(service: MockupService) { holder.__peppypressMockupFixture = service; }
export function getMockupService(): MockupService {
  if (!holder.__peppypressMockupFixture) throw new Error("The isolated mockup fixture is not configured.");
  return holder.__peppypressMockupFixture;
}
