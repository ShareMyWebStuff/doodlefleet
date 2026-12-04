import type { createSeoReviewService } from "../../lib/seo-review/service";
let service: ReturnType<typeof createSeoReviewService> | undefined;
export function setFixtureSeoReviewService(value: ReturnType<typeof createSeoReviewService>) { service = value; }
export function getSeoReviewService() { if (!service) throw new Error("Install the isolated SEO review fixture first."); return service; }
