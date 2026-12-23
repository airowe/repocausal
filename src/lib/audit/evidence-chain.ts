import { z } from "zod";
import { sha256, stableStringify } from "@/lib/hash";

export const EvidenceLedgerCheckpointSchema = z.object({
  version: z.literal(1),
  prunedEntries: z.number().int().nonnegative(),
  prunedThroughSequence: z.number().int().nonnegative(),
  headHash: z.string().min(1),
  prunedAt: z.string()
});
export type EvidenceLedgerCheckpoint = z.infer<typeof EvidenceLedgerCheckpointSchema>;

export function emptyEvidenceCheckpoint(): EvidenceLedgerCheckpoint {
  return { version: 1, prunedEntries: 0, prunedThroughSequence: 0, headHash: "GENESIS", prunedAt: new Date(0).toISOString() };
}

export interface EvidencePruneResult {
  pruned: number;
  retained: number;
  prunedThroughSequence: number;
  headHash: string;
}

export interface HashableEvidenceEntry {
  sequence: number;
  at: string;
  kind: string;
  actor: string;
  tenant: string;
  subject: string;
  payloadHash: string;
  previousHash: string;
  entryHash: string;
  payload: unknown;
}

export function verifyEvidenceChain(
  entries: HashableEvidenceEntry[],
  checkpoint: EvidenceLedgerCheckpoint = emptyEvidenceCheckpoint()
): { valid: boolean; errors: string[] } {
  const errors: string[] = [];
  let previous = checkpoint.headHash;
  let expectedSequence = checkpoint.prunedThroughSequence + 1;
  entries.forEach((entry, index) => {
    if (entry.sequence !== expectedSequence) errors.push(`entry ${index + 1}: sequence ${entry.sequence}`);
    if (entry.previousHash !== previous) errors.push(`entry ${index + 1}: previous hash mismatch`);
    if (entry.payloadHash !== sha256(stableStringify(entry.payload))) errors.push(`entry ${index + 1}: payload hash mismatch`);
    const { entryHash, ...base } = entry;
    if (entryHash !== sha256(stableStringify(base))) errors.push(`entry ${index + 1}: entry hash mismatch`);
    previous = entry.entryHash;
    expectedSequence += 1;
  });
  return { valid: errors.length === 0, errors };
}
