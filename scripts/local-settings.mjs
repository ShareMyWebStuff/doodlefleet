/** Validate the actual local target before Compose or Prisma receives its URL. */
export function validateLocalDatabaseSettings(environment) {
  const { POSTGRES_USER, POSTGRES_PASSWORD, POSTGRES_DB, DATABASE_URL } = environment;
  const configuredPort = environment.POSTGRES_PORT ?? "5432";
  if (!POSTGRES_USER || !POSTGRES_PASSWORD || !POSTGRES_DB || !DATABASE_URL) {
    throw new Error("Set POSTGRES_USER, POSTGRES_PASSWORD, POSTGRES_DB, and DATABASE_URL in .env.local.");
  }
  if (!/^\d+$/.test(configuredPort) || Number(configuredPort) < 1 || Number(configuredPort) > 65535) {
    throw new Error("POSTGRES_PORT must be an available host port between 1 and 65535.");
  }

  let target;
  try {
    target = new URL(DATABASE_URL);
  } catch {
    throw new Error("DATABASE_URL must be a valid local PostgreSQL connection URL.");
  }

  // pg and Prisma support query arguments that can override URL authority.
  // The local example needs none; only the default schema is accepted.
  const queries = [...target.searchParams];
  if (target.hash || queries.some(([name, value]) => name !== "schema" || value !== "public") || queries.length > 1) {
    throw new Error("Local DATABASE_URL query parameters may only contain schema=public; connection target overrides are not allowed.");
  }

  let matches;
  try {
    matches = ["postgres:", "postgresql:"].includes(target.protocol) &&
      ["localhost", "127.0.0.1"].includes(target.hostname) &&
      Number(target.port || "5432") === Number(configuredPort) &&
      decodeURIComponent(target.username) === POSTGRES_USER &&
      decodeURIComponent(target.password) === POSTGRES_PASSWORD &&
      decodeURIComponent(target.pathname.slice(1)) === POSTGRES_DB;
  } catch {
    matches = false;
  }
  if (!matches) {
    throw new Error("DATABASE_URL must point to localhost and match POSTGRES_PORT, POSTGRES_USER, POSTGRES_PASSWORD, and POSTGRES_DB. Keep Railway credentials separate.");
  }
}
