import "server-only";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

export class StorefrontCredentialError extends Error { constructor() { super("The storefront read credential could not be read securely. Check the deployment encryption key or reconnect this exact store."); this.name = "StorefrontCredentialError"; } }
export function createStorefrontCrypto(base64Key: string) {
  const key = () => { const bytes = Buffer.from(base64Key, "base64"); if (bytes.length !== 32 || bytes.toString("base64") !== base64Key) throw new StorefrontCredentialError(); return bytes; };
  const aad = (context: string) => { if (!context || context.length > 2000 || /[\u0000\r\n]/u.test(context)) throw new StorefrontCredentialError(); return Buffer.from(`peppypress/storefront-pilot/credential/v1/${context}`); };
  return {
    encrypt(value: string, context: string) { if (!value || value.length > 4096) throw new StorefrontCredentialError(); const iv = randomBytes(12), cipher = createCipheriv("aes-256-gcm", key(), iv); cipher.setAAD(aad(context)); const ciphertext = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]); return ["sf1", iv.toString("base64url"), cipher.getAuthTag().toString("base64url"), ciphertext.toString("base64url")].join("."); },
    decrypt(value: string, context: string) { try { const parts = value.split("."); if (parts.length !== 4 || parts[0] !== "sf1" || parts.slice(1).some(part => !/^[A-Za-z0-9_-]+$/u.test(part))) throw new Error(); const iv = Buffer.from(parts[1], "base64url"), tag = Buffer.from(parts[2], "base64url"), ciphertext = Buffer.from(parts[3], "base64url"); if (iv.length !== 12 || tag.length !== 16 || !ciphertext.length || [iv, tag, ciphertext].some((part, index) => part.toString("base64url") !== parts[index + 1])) throw new Error(); const decipher = createDecipheriv("aes-256-gcm", key(), iv); decipher.setAAD(aad(context)); decipher.setAuthTag(tag); return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8"); } catch { throw new StorefrontCredentialError(); } }
  };
}
export type StorefrontCrypto = ReturnType<typeof createStorefrontCrypto>;
