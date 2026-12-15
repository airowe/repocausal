import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { z } from "zod";

const EnvelopeSchema = z.object({
  __repocausal_encrypted: z.literal(1),
  alg: z.literal("AES-256-GCM"),
  iv: z.string(),
  tag: z.string(),
  data: z.string()
});

export class DataCipher {
  constructor(private readonly key: Buffer) {
    if (key.length !== 32) throw new Error("Customer-managed key must be exactly 32 bytes");
  }

  static fromEnvironment(): DataCipher | null {
    const value = process.env.REPOCAUSAL_CMK;
    if (!value) return null;
    const key = /^[a-f0-9]{64}$/i.test(value) ? Buffer.from(value, "hex") : Buffer.from(value, "base64");
    return new DataCipher(key);
  }

  encrypt(plaintext: string, aad: string): string {
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", this.key, iv);
    cipher.setAAD(Buffer.from(aad));
    const data = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
    return JSON.stringify({
      __repocausal_encrypted: 1,
      alg: "AES-256-GCM",
      iv: iv.toString("base64"),
      tag: cipher.getAuthTag().toString("base64"),
      data: data.toString("base64")
    });
  }

  decrypt(serialized: string, aad: string): string {
    const envelope = EnvelopeSchema.parse(JSON.parse(serialized));
    const decipher = createDecipheriv("aes-256-gcm", this.key, Buffer.from(envelope.iv, "base64"));
    decipher.setAAD(Buffer.from(aad));
    decipher.setAuthTag(Buffer.from(envelope.tag, "base64"));
    return Buffer.concat([decipher.update(Buffer.from(envelope.data, "base64")), decipher.final()]).toString("utf8");
  }

  static isEncrypted(serialized: string): boolean {
    try { return EnvelopeSchema.safeParse(JSON.parse(serialized)).success; } catch { return false; }
  }
}
