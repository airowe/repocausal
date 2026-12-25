import { promises as fs } from "node:fs";
import path from "node:path";
import { sign as cryptoSign, verify as cryptoVerify } from "node:crypto";
import { z } from "zod";
import { sha256, stableStringify } from "@/lib/hash";
import { PostgresCoordination } from "@/lib/persistence/postgres-coordination";
import { acquireFileLock } from "@/lib/persistence/file-lock";
import { storageSettings } from "@/lib/runtime/settings";
import {
  emptyEvidenceCheckpoint,
  EvidenceLedgerCheckpointSchema,
  verifyEvidenceChain,
  type EvidenceLedgerCheckpoint,
  type EvidencePruneResult
} from "./evidence-chain";

export { EvidenceLedgerCheckpointSchema, type EvidenceLedgerCheckpoint, type EvidencePruneResult } from "./evidence-chain";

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
  ledger: z.literal("causehound-evidence"),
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
    const settings = storageSettings();
    this.file = file ?? settings.evidenceLedgerFile;
    this.preferPostgres = Boolean(settings.postgresUrl) && !file && !settings.evidenceLedgerFileOverride;
  }

  async append(input: { kind: string; actor: string; tenant: string; subject: string; payload: unknown }): Promise<EvidenceLedgerEntry> {
    const postgres = await this.postgres();
    if (postgres) return EvidenceLedgerEntrySchema.parse(await postgres.appendEvidence(input));
    await fs.mkdir(path.dirname(this.file), { recursive: true, mode: 0o700 });
    const release = await this.lock();
    try {
      const { entries, checkpoint } = await this.readFileState();
      const previous = entries.at(-1);
      const payloadHash = sha256(stableStringify(input.payload));
      const base = {
        sequence: (previous?.sequence ?? checkpoint.prunedThroughSequence) + 1,
        at: new Date().toISOString(),
        kind: input.kind,
        actor: input.actor,
        tenant: input.tenant,
        subject: input.subject,
        payloadHash,
        previousHash: previous?.entryHash ?? checkpoint.headHash,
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
    return (await this.readFileState()).entries;
  }

  async checkpoint(): Promise<EvidenceLedgerCheckpoint> {
    const postgres = await this.postgres();
    if (postgres) {
      const stored = await postgres.getEvidenceCheckpoint();
      return stored ? EvidenceLedgerCheckpointSchema.parse({ version: 1, ...stored }) : emptyEvidenceCheckpoint();
    }
    return this.readFileCheckpoint();
  }

  async verify(): Promise<{ valid: boolean; entries: number; errors: string[] }> {
    const [entries, checkpoint] = await Promise.all([this.read(), this.checkpoint()]);
    const verification = verifyEvidenceChain(entries, checkpoint);
    return { valid: verification.valid, entries: entries.length, errors: verification.errors };
  }

  async prune(retentionDays: number): Promise<EvidencePruneResult> {
    if (!Number.isFinite(retentionDays) || retentionDays < 1) throw new Error("Retention must be at least one day");
    const cutoff = Date.now() - retentionDays * 86_400_000;
    const postgres = await this.postgres();
    if (postgres) return postgres.pruneEvidenceBefore(cutoff);

    await fs.mkdir(path.dirname(this.file), { recursive: true, mode: 0o700 });
    const release = await this.lock();
    try {
      const { entries, checkpoint } = await this.readFileState();
      const chain = verifyEvidenceChain(entries, checkpoint);
      if (!chain.valid) throw new Error(`Evidence ledger is invalid: ${chain.errors.join("; ")}`);
      let count = 0;
      while (count < entries.length && Date.parse(entries[count].at) < cutoff) count += 1;
      if (count === 0) {
        return {
          pruned: 0,
          retained: entries.length,
          prunedThroughSequence: checkpoint.prunedThroughSequence,
          headHash: checkpoint.headHash
        };
      }
      const lastPruned = entries[count - 1];
      const remaining = entries.slice(count);
      const nextCheckpoint = EvidenceLedgerCheckpointSchema.parse({
        version: 1,
        prunedEntries: checkpoint.prunedEntries + count,
        prunedThroughSequence: lastPruned.sequence,
        headHash: lastPruned.entryHash,
        prunedAt: new Date().toISOString()
      });
      const checkpointTemp = `${this.checkpointFile()}.${process.pid}.${Date.now()}.tmp`;
      await fs.writeFile(checkpointTemp, `${JSON.stringify(nextCheckpoint, null, 2)}\n`, { mode: 0o600 });
      await fs.rename(checkpointTemp, this.checkpointFile());
      const ledgerTemp = `${this.file}.${process.pid}.${Date.now()}.tmp`;
      await fs.writeFile(ledgerTemp, remaining.length ? `${remaining.map((entry) => JSON.stringify(entry)).join("\n")}\n` : "", { mode: 0o600 });
      await fs.rename(ledgerTemp, this.file);
      return {
        pruned: count,
        retained: remaining.length,
        prunedThroughSequence: nextCheckpoint.prunedThroughSequence,
        headHash: nextCheckpoint.headHash
      };
    } finally {
      await release();
    }
  }

  async exportAttestation(input: { privateKey: string; signer?: string }): Promise<LedgerAttestation> {
    const verification = await this.verify();
    if (!verification.valid) throw new Error(`Evidence ledger is invalid: ${verification.errors.join("; ")}`);
    const [entries, checkpoint] = await Promise.all([this.read(), this.checkpoint()]);
    const head = entries.at(-1);
    if (!head && checkpoint.prunedThroughSequence === 0) throw new Error("Evidence ledger is empty");
    const statement = {
      version: 1 as const,
      ledger: "causehound-evidence" as const,
      entries: checkpoint.prunedEntries + entries.length,
      headSequence: head?.sequence ?? checkpoint.prunedThroughSequence,
      headHash: head?.entryHash ?? checkpoint.headHash,
      signedAt: new Date().toISOString(),
      signer: input.signer ?? "operator",
      algorithm: "Ed25519" as const
    };
    const statementBytes = Buffer.from(stableStringify(statement));
    const signature = cryptoSign(null, statementBytes, input.privateKey.replaceAll("\\n", "\n")).toString("base64");
    return LedgerAttestationSchema.parse({ ...statement, statementHash: sha256(statementBytes.toString("utf8")), signature });
  }

  private checkpointFile(): string {
    return `${this.file}.checkpoint.json`;
  }

  private async readFileCheckpoint(): Promise<EvidenceLedgerCheckpoint> {
    try {
      return EvidenceLedgerCheckpointSchema.parse(JSON.parse(await fs.readFile(/* turbopackIgnore: true */ this.checkpointFile(), "utf8")));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return emptyEvidenceCheckpoint();
      throw error;
    }
  }

  private async readFileState(): Promise<{ entries: EvidenceLedgerEntry[]; checkpoint: EvidenceLedgerCheckpoint }> {
    const checkpoint = await this.readFileCheckpoint();
    const content = await fs.readFile(/* turbopackIgnore: true */ this.file, "utf8").catch((error) => {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return "";
      throw error;
    });
    const lines = content.split("\n").filter(Boolean);
    const entries: EvidenceLedgerEntry[] = [];
    for (const [index, line] of lines.entries()) {
      try { entries.push(EvidenceLedgerEntrySchema.parse(JSON.parse(line))); }
      catch {
        if (index === lines.length - 1) break;
        throw new Error(`Evidence ledger line ${index + 1} is invalid`);
      }
    }
    return { entries: entries.filter((entry) => entry.sequence > checkpoint.prunedThroughSequence), checkpoint };
  }

  private async lock(): Promise<() => Promise<void>> {
    return acquireFileLock(`${this.file}.lock`);
  }

  private async postgres(): Promise<PostgresCoordination | null> {
    if (!this.preferPostgres) return null;
    const coordination = await PostgresCoordination.fromEnvironment();
    if (coordination) await coordination.migrate(storageSettings().postgresUrl!);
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
