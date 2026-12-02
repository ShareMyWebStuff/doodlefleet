import "server-only";

export type PrintShrimpConfiguration = { encryptionKey: string };

export class PrintShrimpConfigurationError extends Error {
  constructor() {
    super("Set a stable 32-byte base64 PRINTSHRIMP_CREDENTIAL_ENCRYPTION_KEY before storing supplier credentials.");
    this.name = "PrintShrimpConfigurationError";
  }
}

export function printShrimpEncryptionKey(value: string): Buffer {
  const decoded = Buffer.from(value, "base64");
  if (!/^[A-Za-z0-9+/]{43}=$/u.test(value) || decoded.length !== 32 || decoded.toString("base64") !== value) throw new PrintShrimpConfigurationError();
  return decoded;
}

export function readPrintShrimpConfiguration(environment: Record<string, string | undefined> = process.env): PrintShrimpConfiguration {
  return { encryptionKey: environment.PRINTSHRIMP_CREDENTIAL_ENCRYPTION_KEY?.trim() ?? "" };
}

export function printShrimpConfigurationIssue(configuration: PrintShrimpConfiguration): string | null {
  try { printShrimpEncryptionKey(configuration.encryptionKey); return null; }
  catch { return new PrintShrimpConfigurationError().message; }
}
