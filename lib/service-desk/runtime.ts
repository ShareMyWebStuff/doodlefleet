import "server-only";

import { getDatabase } from "@/lib/db";
import { authOrigin } from "@/lib/env";
import { sendAuthEmail } from "@/lib/auth/email";
import { createServiceDeskService } from "@/lib/service-desk/service";

export function getServiceDeskService() {
  return createServiceDeskService({ database: getDatabase(), baseURL: authOrigin(), sendEmail: sendAuthEmail });
}
