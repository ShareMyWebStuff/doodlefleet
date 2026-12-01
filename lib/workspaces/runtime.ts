import "server-only";

import { sendAuthEmail } from "@/lib/auth/email";
import { getDatabase } from "@/lib/db";
import { authOrigin } from "@/lib/env";
import { createInvitationService } from "@/lib/workspaces/invitations";

export function getInvitationService() {
  return createInvitationService({ database: getDatabase(), baseURL: authOrigin(), sendEmail: sendAuthEmail });
}
