import "server-only";
import { createHash, randomBytes } from "node:crypto";

export function hashInvitationToken(value: unknown): string | null {
  return typeof value === "string" && /^[a-f0-9]{64}$/.test(value) ? createHash("sha256").update(value).digest("hex") : null;
}

export function issueInvitationToken() {
  const token = randomBytes(32).toString("hex");
  return { token, hash: createHash("sha256").update(token).digest("hex") };
}
