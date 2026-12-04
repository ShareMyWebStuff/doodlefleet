import { randomUUID } from "node:crypto";
import { createServiceWorkloadService } from "../../lib/service-workload/service";
import type { WorkloadDetail, WorkloadReport } from "../../lib/service-workload/policy";
import { createServiceWorkloadFixtureBase } from "./service-workload-base";
import { setServiceWorkloadFixtureClock } from "./service-workload-clock";
import { installServiceWorkloadFixture } from "./service-workload-runtime";
import { workloadRoute } from "./service-workload-http";
import { createAssignedClientWorkService } from "../../lib/assigned-client-work/service";
import { installAssignedWorkFixture } from "./assigned-client-work-runtime";
import { createServiceCoverService } from "../../lib/service-workload/cover-service";
import { installServiceCoverFixture } from "./service-workload-cover-runtime";

export async function createServiceWorkloadFixture(options: { baseURL?: string; migrateThrough?: string } = {}) {
  const base = await createServiceWorkloadFixtureBase(options);
  try {
    setServiceWorkloadFixtureClock(base.now);
    const service = createServiceWorkloadService({ database: base.database.prisma, now: base.now }); installServiceWorkloadFixture(service);
    const covers = createServiceCoverService({ database: base.database.prisma, now: base.now }); installServiceCoverFixture(covers);
    const assignedWork = createAssignedClientWorkService({ database: base.database.prisma, now: base.now }); installAssignedWorkFixture(assignedWork);
    const params = { engagementId: base.main.id }, filters = { startDate: "2026-12-01", endDate: "2026-12-31", currency: "GBP", revenueBasis: "invoices" };
    const state = (actor = base.lead, engagementId = base.main.id) => base.http.json<WorkloadDetail>(workloadRoute, "GET", undefined, actor, { engagementId });
    const report = (search: Record<string, string> = {}, actor = base.lead) => base.http.json<WorkloadReport>(workloadRoute + "/report", "GET", undefined, actor, params, 200, { ...filters, cutoff: base.now().toISOString(), ...search });
    const rate = (changes: Record<string, unknown> = {}) => base.http.json<WorkloadDetail>(workloadRoute + "/rates", "POST", { operatorId: base.operator.id, currency: "GBP", hourlyMinor: 3000, effectiveFrom: "2026-12-01", reference: "PP057-OPERATOR-GBP30-PER-HOUR", requestKey: randomUUID(), ...changes }, base.lead, params);
    const effort = (taskId: string, activity: string, minutes: number, changes: Record<string, unknown> = {}, actor = base.operator) => base.http.json<WorkloadDetail>(workloadRoute + "/effort", "POST", { taskId, reference: "PP057-" + activity.toUpperCase(), workDate: "2026-12-03", minutes, activity, revisionCount: activity === "revision" ? 1 : 0, notes: "Internal actual effort recorded against the exact work item; no merchant charge or retail posting.", requestKey: randomUUID(), ...changes }, actor, params);
    return { ...base, service, covers, assignedWork, params, filters, state, report, rate, effort };
  } catch (error) { await base.close(); throw error; }
}
export type ServiceWorkloadFixture = Awaited<ReturnType<typeof createServiceWorkloadFixture>>;
