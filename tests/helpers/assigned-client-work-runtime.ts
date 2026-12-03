import type { createAssignedClientWorkService } from "../../lib/assigned-client-work/service";
import type { createBuyerProofService } from "../../lib/buyer-proofs/service";

let desk: ReturnType<typeof createAssignedClientWorkService> | null = null;
let proofs: ReturnType<typeof createBuyerProofService> | null = null;
export function installAssignedWorkFixture(value: NonNullable<typeof desk>, proofService?: NonNullable<typeof proofs>) { desk = value; proofs = proofService ?? null; }
export function getAssignedClientWorkService() { if (!desk) throw new Error("Install the isolated assigned client work fixture."); return desk; }
export function getBuyerProofService() { if (!proofs) throw new Error("Install the isolated buyer-proof fixture."); return proofs; }
