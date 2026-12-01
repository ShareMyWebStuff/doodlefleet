import "server-only";

import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { EtsyConfigurationError } from "@/lib/etsy/config";

export class EtsyCredentialError extends Error {
  constructor() { super("The saved Etsy credentials could not be read securely. Check the deployment encryption key or reconnect this shop."); this.name = "EtsyCredentialError"; }
}
export function createEtsyCrypto(base64Key: string) {
  function key() {
    const decoded = Buffer.from(base64Key, "base64");
    if (decoded.length !== 32 || decoded.toString("base64") !== base64Key) throw new EtsyConfigurationError("Set a stable 32-byte base64 ETSY_TOKEN_ENCRYPTION_KEY before using Etsy credentials.");
    return decoded;
  }
  return {
    encrypt(plaintext: string, context: string): string {
      if (typeof plaintext !== "string" || !plaintext || plaintext.length > 65_536 || typeof context !== "string" || !context || context.length > 2000) throw new EtsyCredentialError();
      const iv = randomBytes(12);
      const cipher = createCipheriv("aes-256-gcm", key(), iv);
      cipher.setAAD(Buffer.from(context, "utf8"));
      const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
      return ["v1", iv.toString("base64url"), cipher.getAuthTag().toString("base64url"), ciphertext.toString("base64url")].join(".");
    },
    decrypt(envelope: string, context: string): string {
      const encryptionKey = key();
      try {
        if (typeof envelope !== "string" || envelope.length > 100_000 || typeof context !== "string" || !context || context.length > 2000) throw new Error();
        const parts = envelope.split(".");
        if (parts.length !== 4 || parts[0] !== "v1" || parts.slice(1).some((part) => !/^[A-Za-z0-9_-]+$/u.test(part))) throw new Error();
        const iv = Buffer.from(parts[1], "base64url"); const tag = Buffer.from(parts[2], "base64url"); const ciphertext = Buffer.from(parts[3], "base64url");
        if (iv.length !== 12 || tag.length !== 16 || !ciphertext.length) throw new Error();
        const decipher = createDecipheriv("aes-256-gcm", encryptionKey, iv);
        decipher.setAAD(Buffer.from(context, "utf8"));
        decipher.setAuthTag(tag);
        return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
      } catch { throw new EtsyCredentialError(); }
    },
  };
}
