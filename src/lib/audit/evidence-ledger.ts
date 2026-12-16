import { promises as fs } from "node:fs";
import path from "node:path";
import { z } from "zod";
import { sha256, stableStringify } from "@/lib/hash";

export const EvidenceLedgerEntrySchema = z.object({
  sequence: z.number().int().positive(),
  at: z.string(),
  kind: z.string().min(1),
  actor: z.string().min(1),
  tenant: z.string().min(1),
  subject: z.string().min(1),
  payloadHash: z.string(),
  previousHash: z.string(),
  entryHash: z.string(),
  payload: z.unknown()
});
export type EvidenceLedgerEntry = z.infer<typeof EvidenceLedgerEntrySchema>;

export class EvidenceLedger {
  constructor(private readonly file = process.env.REPOCAUSAL_EVIDENCE_LEDGER ?? path.join(process.cwd(), ".repocausal", "audit", "evidence-ledger.jsonl")) {}

  async append(input: { kind: string; actor: string; tenant: string; subject: string; payload: unknown }): Promise<EvidenceLedgerEntry> {
    await fs.mkdir(path.dirname(this.file), { recursive: true, mode: 0o700 });
    const release = await this.lock();
    try {
      const entries = await this.read();
      const previous = entries.at(-1);
      const payloadHash = sha256(stableStringify(input.payload));
      const base = {
        sequence: (previous?.sequence ?? 0) + 1,
        at: new Date().toISOString(),
        kind: input.kind,
        actor: input.actor,
        tenant: input.tenant,
        subject: input.subject,
        payloadHash,
        previousHash: previous?.entryHash ?? "GENESIS",
        payload: input.payload
      };
      const entry = EvidenceLedgerEntrySchema.parse({ ...base, entryHash: sha256(stableStringify(base)) });
      await fs.appendFile(this.file, `${JSON.stringify(entry)}\n`, { mode: 0o600 });
      return entry;
    } finally {
      await release();
    }
  }

  async read(): Promise<EvidenceLedgerEntry[]> {
    const content = await fs.readFile(this.file, "utf8").catch((error) => {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return "";
      throw error;
    });
    return content.split("\n").filter(Boolean).map((line, index) => {
      try { return EvidenceLedgerEntrySchema.parse(JSON.parse(line)); }
      catch { throw new Error(`Evidence ledger line ${index + 1} is invalid`); }
    });
  }

  async verify(): Promise<{ valid: boolean; entries: number; errors: string[] }> {
    const entries = await this.read().catch((error) => { throw error; });
    const errors: string[] = [];
    let previous = "GENESIS";
    entries.forEach((entry, index) => {
      if (entry.sequence !== index + 1) errors.push(`entry ${index + 1}: sequence ${entry.sequence}`);
      if (entry.previousHash !== previous) errors.push(`entry ${index + 1}: previous hash mismatch`);
      if (entry.payloadHash !== sha256(stableStringify(entry.payload))) errors.push(`entry ${index + 1}: payload hash mismatch`);
      const { entryHash, ...base } = entry;
      if (entryHash !== sha256(stableStringify(base))) errors.push(`entry ${index + 1}: entry hash mismatch`);
      previous = entry.entryHash;
    });
    return { valid: errors.length === 0, entries: entries.length, errors };
  }

  private async lock(): Promise<() => Promise<void>> {
    const lockFile = `${this.file}.lock`;
    for (let attempt = 0; attempt < 80; attempt += 1) {
      try {
        const handle = await fs.open(lockFile, "wx", 0o600);
        return async () => { await handle.close(); await fs.unlink(lockFile).catch(() => undefined); };
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
        await new Promise((resolve) => setTimeout(resolve, 25));
      }
    }
    throw new Error("Evidence ledger is busy");
  }
}
