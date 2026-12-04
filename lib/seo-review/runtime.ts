import "server-only";
import { getDatabase } from "@/lib/db";
import { createSeoReviewService } from "@/lib/seo-review/service";
import { createConfiguredSeoAiProvider, SeoAiProviderError, type SeoAiProvider } from "@/lib/seo-review/provider";
export function getSeoReviewService() {
  let provider: SeoAiProvider | null = null;
  try { provider = createConfiguredSeoAiProvider(); } catch (error) { if (!(error instanceof SeoAiProviderError) || error.kind !== "configuration") throw error; }
  return createSeoReviewService({ database: getDatabase(), provider });
}
