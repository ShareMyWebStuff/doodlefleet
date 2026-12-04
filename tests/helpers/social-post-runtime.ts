import type { createSocialPostService } from "../../lib/social-posts/service";

type Service = ReturnType<typeof createSocialPostService>;
const holder = globalThis as typeof globalThis & { __peppypressSocialPostFixture?: Service };
export function setFixtureSocialPostService(service: Service) { holder.__peppypressSocialPostFixture = service; }
export function getSocialPostService(): Service {
  if (!holder.__peppypressSocialPostFixture) throw new Error("Install the isolated social-post fixture first.");
  return holder.__peppypressSocialPostFixture;
}
