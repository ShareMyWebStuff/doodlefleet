import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { inspect } from "node:util";
import test from "node:test";
import type { PrismaClient } from "../generated/prisma/client";
import { createDoodleFleetAuth } from "../lib/auth/config";

test("PP042 authentication diagnostics cannot write provider secrets or buyer values to application logs", async () => {
  const messages: string[] = [];
  const previous = { log: console.log, warn: console.warn, error: console.error };
  const capture = (...args: unknown[]) => { messages.push(args.map((value) => inspect(value)).join(" ")); };
  console.log = capture; console.warn = capture; console.error = capture;
  try {
    // Creating the auth context does not need a network or a database query.
    const auth = createDoodleFleetAuth({
      database: {} as PrismaClient,
      baseURL: "https://doodlefleet.example.test",
      secret: randomBytes(48).toString("hex"),
      sendEmail: async () => { throw new Error("A logger test cannot deliver email."); },
    });
    const context = await auth.$context;
    const sensitive = {
      email: "PRIVATE-BUYER@example.test", address: "PRIVATE-BUYER-ADDRESS",
      personalisation: "PRIVATE-PROOF-WORDING", authorization: "PRIVATE-CREDENTIAL",
      url: "https://private.example.test/master?X-Amz-Signature=PRIVATE-SIGNED-URL",
    };
    context.logger.error("Provider error with private arguments", sensitive, new Error(JSON.stringify(sensitive)));
    context.logger.warn("Provider warning with private arguments", sensitive);
    context.logger.info("Provider information with private arguments", sensitive);
    context.logger.debug("Provider debug with private arguments", sensitive);
    assert.equal(auth.options.logger?.disabled, true);
    assert.equal(messages.join("\n"), "");
  } finally {
    console.log = previous.log; console.warn = previous.warn; console.error = previous.error;
  }
});
