export class ConfigurationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ConfigurationError";
  }
}

export function requiredEnvironment(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new ConfigurationError(`Set ${name} before running this operation.`);
  return value;
}

export function authOrigin(): string {
  const url = new URL(requiredEnvironment("BETTER_AUTH_URL"));
  if (url.username || url.password || url.search || url.hash || url.pathname !== "/") {
    throw new ConfigurationError("BETTER_AUTH_URL must be an origin without a path or credentials.");
  }
  if (url.protocol !== "https:" && !(url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname))) {
    throw new ConfigurationError("BETTER_AUTH_URL must use HTTPS outside local development.");
  }
  return url.origin;
}
