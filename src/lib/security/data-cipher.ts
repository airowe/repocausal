import { readFileSync } from "node:fs";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { z } from "zod";
import { runtimeEnvironment } from "@/lib/runtime/config";

const EnvelopeSchema = z.object({
  __causehound_encrypted: z.literal(1),
  alg: z.literal("AES-256-GCM"),
  iv: z.string(),
  tag: z.string(),
  data: z.string()
});

export class DataCipher {
  private readonly keys: Buffer[];
  constructor(key: Buffer | Buffer[]) {
    this.keys = Array.isArray(key) ? key : [key];
    if (this.keys.length === 0 || this.keys.some((item) => item.length !== 32)) throw new Error("Customer-managed keys must be exactly 32 bytes");
  }

  static fromEnvironment(env: Record<string, string | undefined> = runtimeEnvironment()): DataCipher | null {
    const inline = env.CAUSEHOUND_CMK?.trim();
    const keyFile = env.CAUSEHOUND_CMK_FILE?.trim();
    if (!inline && !keyFile) return null;
    const value = inline || (keyFile ? readFileSync(keyFile, "utf8").trim() : "");
    return new DataCipher(value.split(",").map(parseKey).filter((item) => item.length > 0));
  }

  get keyCount(): number { return this.keys.length; }

  encrypt(plaintext: string, aad: string): string {
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", this.keys[0], iv);
    cipher.setAAD(Buffer.from(aad));
    const data = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
    return JSON.stringify({ __causehound_encrypted: 1, alg: "AES-256-GCM", iv: iv.toString("base64"), tag: cipher.getAuthTag().toString("base64"), data: data.toString("base64") });
  }

  decrypt(serialized: string, aad: string): string {
    const envelope = EnvelopeSchema.parse(JSON.parse(serialized));
    let lastError: unknown = null;
    for (const key of this.keys) {
      try {
        const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(envelope.iv, "base64"));
        decipher.setAAD(Buffer.from(aad));
        decipher.setAuthTag(Buffer.from(envelope.tag, "base64"));
        return Buffer.concat([decipher.update(Buffer.from(envelope.data, "base64")), decipher.final()]).toString("utf8");
      } catch (error) { lastError = error; }
    }
    throw lastError instanceof Error ? lastError : new Error("Unable to decrypt with configured customer keys");
  }

  static isEncrypted(serialized: string): boolean {
    try { return EnvelopeSchema.safeParse(JSON.parse(serialized)).success; } catch { return false; }
  }
}

function parseKey(value: string): Buffer {
  const trimmed = value.trim();
  if (!trimmed) return Buffer.alloc(0);
  return /^[a-f0-9]{64}$/i.test(trimmed) ? Buffer.from(trimmed, "hex") : Buffer.from(trimmed, "base64");
}
