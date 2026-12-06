import "server-only";

export const ARTWORK_MAX_BYTES = 100 * 1024 * 1024;
export const ARTWORK_MAX_PIXELS = 100_000_000;
export const ARTWORK_UPLOAD_SECONDS = 600;
export const ARTWORK_CONTENT_TYPES = ["image/png", "image/jpeg"] as const;
export type ArtworkContentType = typeof ARTWORK_CONTENT_TYPES[number];
export type ArtworkConfiguration = {
  accountId: string;
  bucketName: string;
  accessKeyId: string;
  secretAccessKey: string;
  jurisdiction: "" | "eu" | "us" | "fedramp";
  configurationIssue?: string | null;
};

export class ArtworkConfigurationError extends Error {
  constructor() { super("Private artwork storage is not configured. Contact DoodleFleet before uploading a master."); this.name = "ArtworkConfigurationError"; }
}

export function artworkConfigurationIssue(configuration: ArtworkConfiguration): string | null {
  if (configuration.configurationIssue || !/^[a-f0-9]{32}$/u.test(configuration.accountId) || !/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/u.test(configuration.bucketName) || !configuration.accessKeyId || !configuration.secretAccessKey || /[\s\u0000-\u001f\u007f]/u.test(configuration.accessKeyId + configuration.secretAccessKey) || !["", "eu", "us", "fedramp"].includes(configuration.jurisdiction)) return new ArtworkConfigurationError().message;
  return null;
}

export function assertArtworkConfigured(configuration: ArtworkConfiguration): void {
  if (artworkConfigurationIssue(configuration)) throw new ArtworkConfigurationError();
}

export function readArtworkConfiguration(environment: Record<string, string | undefined> = process.env): ArtworkConfiguration {
  const jurisdiction = environment.R2_JURISDICTION?.trim() ?? "";
  return {
    accountId: environment.R2_ACCOUNT_ID?.trim() ?? "",
    bucketName: environment.R2_BUCKET_NAME?.trim() ?? "",
    accessKeyId: environment.R2_ACCESS_KEY_ID?.trim() ?? "",
    secretAccessKey: environment.R2_SECRET_ACCESS_KEY?.trim() ?? "",
    jurisdiction: ["", "eu", "us", "fedramp"].includes(jurisdiction) ? jurisdiction as ArtworkConfiguration["jurisdiction"] : "",
    configurationIssue: ["", "eu", "us", "fedramp"].includes(jurisdiction) ? null : "Choose a supported R2 bucket jurisdiction.",
  };
}
