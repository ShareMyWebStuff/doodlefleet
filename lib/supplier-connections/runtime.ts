import "server-only";
import { getDatabase } from "@/lib/db";
import { readPrintShrimpConfiguration } from "@/lib/supplier-connections/config";
import { createPrintShrimpCrypto } from "@/lib/supplier-connections/crypto";
import { createPrintShrimpProvider } from "@/lib/supplier-connections/provider";
import { createSupplierConnectionService } from "@/lib/supplier-connections/service";

export function getSupplierConnectionService() {
  const configuration = readPrintShrimpConfiguration();
  return createSupplierConnectionService({ database: getDatabase(), provider: createPrintShrimpProvider(), crypto: createPrintShrimpCrypto(configuration.encryptionKey) });
}
