import { EvidenceLedger } from "./evidence-ledger";

export interface AdminAuditResult {
  recorded: boolean;
  sequence: number | null;
  error: string | null;
}

export async function recordAdminChange(input: {
  kind: string;
  actor: string;
  tenant: string;
  subject: string;
  payload: unknown;
}): Promise<AdminAuditResult> {
  try {
    const entry = await new EvidenceLedger().append(input);
    return { recorded: true, sequence: entry.sequence, error: null };
  } catch (error) {
    return { recorded: false, sequence: null, error: error instanceof Error ? error.message : "Audit write failed" };
  }
}
