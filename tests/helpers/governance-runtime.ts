import type { createGovernanceService } from "../../lib/governance/service";

type Service = ReturnType<typeof createGovernanceService>;
const holder = globalThis as typeof globalThis & { __doodlefleetGovernanceFixture?: Service };
export function setFixtureGovernanceService(service: Service) { holder.__doodlefleetGovernanceFixture = service; }
export function getGovernanceService(): Service {
  if (!holder.__doodlefleetGovernanceFixture) throw new Error("Install the isolated activity and retention fixture service.");
  return holder.__doodlefleetGovernanceFixture;
}
