import type { createCustomerCaseService } from "../../lib/customer-cases/service";
import type { createCustomerCaseEvidenceService } from "../../lib/customer-cases/evidence";

let fixture: { service: ReturnType<typeof createCustomerCaseService>; evidence: ReturnType<typeof createCustomerCaseEvidenceService> } | null = null;
export function setFixtureCustomerCases(value: NonNullable<typeof fixture>) { fixture = value; }
export function getCustomerCaseService() { if (!fixture) throw new Error("Install the local customer case fixture."); return fixture.service; }
export function getCustomerCaseEvidenceService() { if (!fixture) throw new Error("Install the local customer evidence fixture."); return fixture.evidence; }
