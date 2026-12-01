import "server-only";

import { getDatabase } from "@/lib/db";
import { readEtsyConfiguration } from "@/lib/etsy/config";
import { createEtsyCrypto } from "@/lib/etsy/crypto";
import { createEtsyProvider } from "@/lib/etsy/provider";
import { createEtsyConnectionService } from "@/lib/etsy/connections";

export function getEtsyConnectionService() {
  const configuration = readEtsyConfiguration();
  return createEtsyConnectionService({ database: getDatabase(), configuration, provider: createEtsyProvider(configuration), crypto: createEtsyCrypto(configuration.encryptionKey) });
}
