import { promises as fs } from "node:fs";
import path from "node:path";
import { sign as cryptoSign, verify as cryptoVerify } from "node:crypto";
import { z } from "zod";
import { sha256, stableStringify } from "@/lib/hash";
import { PostgresCoordination } from "@/lib/persistence/postgres-coordination";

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

export const LedgerAttestationSchema = z.object({
  version: z.literal(1),
  ledger: z.literal("repocausal-evidence"),
  entries: z.number().int().nonnegative(),
  headSequence: z.number().int().positive(),
  headHash: z.string(),
  signedAt: z.string(),
  signer: z.string(),
  algorithm: z.literal("Ed25519"),
  statementHash: z.string(),
  signature: z.string()
});
export type LedgerAttestation = z.infer<typeof LedgerAttestationSchema>;

export class EvidenceLedger {
  private readonly file: string;
  private readonly preferPostgres: boolean;

  constructor(file?: string) {
    this.file = file ?? process.env.REPOCAUSAL_EVIDENCE_LEDGER ?? path.join(process.cwd(), ".repocausal", "audit", "evidence-ledger.jsonl");
    this.preferPostgres = Boolean(process.env.REPOCAUSAL_POSTGRES_URL) && !file && !process.env.REPOCAUSAL_EVIDENCE_LEDGER;
  }

  async append(input: { kind: string; actor: string; tenant: string; subject: string; payload: unknown }): Promise<EvidenceLedgerEntry> {
    const postgres = await this.postgres();
    if (postgres) return EvidenceLedgerEntrySchema.parse(await postgres.appendEvidence(input));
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
    const postgres = await this.postgres();
    if (postgres) return (await postgres.readEvidence()).map((entry) => EvidenceLedgerEntrySchema.parse(entry));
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

  async exportAttestation(input: { privateKey: string; signer?: string }): Promise<LedgerAttestation> {
    const verification = await this.verify();
    if (!verification.valid) throw new Error(`Evidence ledger is invalid: ${verification.errors.join("; ")}`);
    const entries = await this.read();
    const head = entries.at(-1);
    if (!head) throw new Error("Evidence ledger is empty");
    const statement = {
      version: 1 as const,
      ledger: "repocausal-evidence" as const,
      entries: entries.length,
      headSequence: head.sequence,
      headHash: head.entryHash,
      signedAt: new Date().toISOString(),
      signer: input.signer ?? "operator",
      algorithm: "Ed25519" as const
    };
    const statementBytes = Buffer.from(stableStringify(statement));
    const signature = cryptoSign(null, statementBytes, input.privateKey.replaceAll("\\n", "\n")).toString("base64");
    return LedgerAttestationSchema.parse({ ...statement, statementHash: sha256(statementBytes.toString("utf8")), signature });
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

  private async postgres(): Promise<PostgresCoordination | null> {
    if (!this.preferPostgres) return null;
    const coordination = await PostgresCoordination.fromEnvironment();
    if (coordination) await coordination.migrate(process.env.REPOCAUSAL_POSTGRES_URL);
    return coordination;
  }
}

export function verifyLedgerAttestation(attestation: unknown, publicKey: string): boolean {
  const parsed = LedgerAttestationSchema.safeParse(attestation);
  if (!parsed.success) return false;
  const { signature, statementHash, ...statement } = parsed.data;
  const statementBytes = Buffer.from(stableStringify(statement));
  if (sha256(statementBytes.toString("utf8")) !== statementHash) return false;
  return cryptoVerify(null, statementBytes, publicKey.replaceAll("\\n", "\n"), Buffer.from(signature, "base64"));
}
