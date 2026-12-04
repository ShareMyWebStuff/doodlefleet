import { createApprovalRepository as realApprovalRepository } from "../../lib/workspaces/approvals";
export * from "../../lib/workspaces/approvals";

const holder = globalThis as typeof globalThis & { __peppypressPaidCampaignApprovalClock?: () => Date };
export function setFixturePaidCampaignApprovalClock(now: () => Date) { holder.__peppypressPaidCampaignApprovalClock = now; }
/** Keep the real PP005 handler and decision implementation. Only its default
 * server clock is replaced inside the isolated fixture process, never Next. */
export function createApprovalRepository(...args: Parameters<typeof realApprovalRepository>) {
  const [database, options] = args;
  return realApprovalRepository(database, { ...options, now: options?.now ?? holder.__peppypressPaidCampaignApprovalClock });
}
