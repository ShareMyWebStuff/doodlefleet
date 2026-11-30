import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { parseEnv } from "node:util";

function nonempty(value) {
  return typeof value === "string" && value.trim().length > 0;
}

function withoutSecretAssignments(contents) {
  // Skip complete quoted values for every key, including multiline values,
  // so a secret-looking line inside another setting is never modified.
  const assignment = /^[ \t]*(?:export[ \t]+)?([A-Za-z_][A-Za-z0-9_]*)[ \t]*=[ \t]*/gm;
  let match;
  let cursor = 0;
  let result = "";
  while ((match = assignment.exec(contents))) {
    const valueStart = assignment.lastIndex;
    const quote = contents[valueStart];
    const closingQuote = ["\"", "'", "`"].includes(quote) ? contents.indexOf(quote, valueStart + 1) : -1;
    const newline = contents.indexOf("\n", closingQuote >= 0 ? closingQuote + 1 : valueStart);
    const end = newline < 0 ? contents.length : newline + 1;
    if (match[1] === "BETTER_AUTH_SECRET") {
      result += contents.slice(cursor, match.index);
      cursor = end;
    }
    assignment.lastIndex = end;
  }
  return result + contents.slice(cursor);
}

/**
 * Uses only Node builtins so env:setup can run before npm ci.
 * @param {string} root
 * @param {Record<string, string | undefined>} [environment]
 */
export function ensureLocalEnvironment(root, environment = process.env) {
  const target = resolve(root, ".env.local");
  const example = resolve(root, ".env.example");
  const fallback = resolve(root, ".env");
  const exists = existsSync(target);
  const original = exists ? readFileSync(target, "utf8") : readFileSync(example, "utf8");
  let contents = original;
  const localSecret = parseEnv(contents).BETTER_AUTH_SECRET;

  if (!nonempty(localSecret)) {
    const fallbackSecret = existsSync(fallback) ? parseEnv(readFileSync(fallback, "utf8")).BETTER_AUTH_SECRET : undefined;
    contents = withoutSecretAssignments(contents);
    if (!nonempty(environment.BETTER_AUTH_SECRET) && !nonempty(fallbackSecret)) {
      const newline = original.includes("\r\n") ? "\r\n" : "\n";
      if (contents && !contents.endsWith("\n")) contents += newline;
      contents += `BETTER_AUTH_SECRET=${randomBytes(48).toString("base64url")}${newline}`;
    }
    // Inherited secrets stay in their original source. Copying/requoting them
    // could change Next.js variable expansion (for example, embedded $ values).
  }

  if (!exists || contents !== original) writeFileSync(target, contents, { mode: 0o600 });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    ensureLocalEnvironment(resolve(dirname(fileURLToPath(import.meta.url)), ".."));
    console.log(".env.local is ready. Existing settings and inherited auth secrets are preserved; no secrets are printed.");
  } catch {
    console.error("Could not prepare .env.local. Check access to the existing environment files and .env.example.");
    process.exitCode = 1;
  }
}
