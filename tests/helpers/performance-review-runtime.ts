import type { createPerformanceReviewService } from "../../lib/performance-reviews/service";

let fixture: ReturnType<typeof createPerformanceReviewService> | null = null;
export function setFixturePerformanceReviews(value: NonNullable<typeof fixture>) { fixture = value; }
export function getPerformanceReviewService() {
  if (!fixture) throw new Error("Install the disposable monthly-review fixture service.");
  return fixture;
}
