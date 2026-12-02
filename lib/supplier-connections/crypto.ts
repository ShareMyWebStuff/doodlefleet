import "server-only";

import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { printShrimpEncryptionKey } from "@/lib/supplier-connections/config";

export class PrintShrimpCredentialError extends Error {
  constructor() {
    super("The saved supplier credential could not be read securely. Check the deployment encryption key or reconnect the supplier account.");
    this.name = "PrintShrimpCredentialError";
  }
}

function associatedData(context: string) {
  if (typeof context !== "string" || !context || context.length > 2000 || /[\u0000\r\n]/u.test(context)) throw new PrintShrimpCredentialError();
  return Buffer.from(`peppypress/printshrimp/credential/v1/${context}`, "utf8");
}

export function createPrintShrimpCrypto(base64Key: string) {
  return {
    encrypt(plaintext: string, context: string): string {
      if (typeof plaintext !== "string" || !plaintext || plaintext.length > 16_384) throw new PrintShrimpCredentialError();
      const key = printShrimpEncryptionKey(base64Key), iv = randomBytes(12);
      const cipher = createCipheriv("aes-256-gcm", key, iv);
      cipher.setAAD(associatedData(context));
      const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
      return ["ps1", iv.toString("base64url"), cipher.getAuthTag().toString("base64url"), encrypted.toString("base64url")].join(".");
    },
    decrypt(envelope: string, context: string): string {
      const key = printShrimpEncryptionKey(base64Key);
      try {
        if (typeof envelope !== "string" || envelope.length > 40_000) throw new Error();
        const parts = envelope.split(".");
        if (parts.length !== 4 || parts[0] !== "ps1" || parts.slice(1).some((part) => !/^[A-Za-z0-9_-]+$/u.test(part))) throw new Error();
        const iv = Buffer.from(parts[1], "base64url"), tag = Buffer.from(parts[2], "base64url"), encrypted = Buffer.from(parts[3], "base64url");
        if (iv.length !== 12 || tag.length !== 16 || !encrypted.length) throw new Error();
        if ([iv, tag, encrypted].some((part, index) => part.toString("base64url") !== parts[index + 1])) throw new Error();
        const decipher = createDecipheriv("aes-256-gcm", key, iv);
        decipher.setAAD(associatedData(context));
        decipher.setAuthTag(tag);
        return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString("utf8");
      } catch { throw new PrintShrimpCredentialError(); }
    },
  };
}

export type PrintShrimpCrypto = ReturnType<typeof createPrintShrimpCrypto>;
