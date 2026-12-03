import type { createGovernanceService } from "../../lib/governance/service";

type Service = ReturnType<typeof createGovernanceService>;
const holder = globalThis as typeof globalThis & { __peppypressGovernanceFixture?: Service };
export function setFixtureGovernanceService(service: Service) { holder.__peppypressGovernanceFixture = service; }
export function getGovernanceService(): Service {
  if (!holder.__peppypressGovernanceFixture) throw new Error("Install the isolated activity and retention fixture service.");
  return holder.__peppypressGovernanceFixture;
}
