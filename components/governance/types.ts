import type { createGovernanceService } from "@/lib/governance/service";
type Service = ReturnType<typeof createGovernanceService>;
export type ActivityData = Awaited<ReturnType<Service["list"]>>;
export type ActivityDetailData = Awaited<ReturnType<Service["detail"]>>;
export type RetentionData = Awaited<ReturnType<Service["retention"]>>;
