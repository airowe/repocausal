import { afterEach, describe, expect, it } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { recordAdminChange } from "@/lib/audit/admin-audit";
import { EvidenceLedger } from "@/lib/audit/evidence-ledger";

const tempDirs: string[] = [];
afterEach(async () => { await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true }))); });

describe("admin audit", () => {
  it("records control-plane changes in the verifiable ledger", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "repocausal-admin-audit-"));
    tempDirs.push(root);
    const previous = process.env.REPOCAUSAL_EVIDENCE_LEDGER;
    process.env.REPOCAUSAL_EVIDENCE_LEDGER = path.join(root, "ledger.jsonl");
    try {
      const result = await recordAdminChange({ kind: "tenant-policy-update", actor: "admin@example.com", tenant: "acme", subject: "tenant-policy", payload: { retentionDays: 30 } });
      expect(result).toMatchObject({ recorded: true, sequence: 1, error: null });
      expect((await new EvidenceLedger().verify()).valid).toBe(true);
    } finally {
      if (previous === undefined) delete process.env.REPOCAUSAL_EVIDENCE_LEDGER; else process.env.REPOCAUSAL_EVIDENCE_LEDGER = previous;
    }
  });

  it("returns a structured failure instead of throwing when the ledger cannot be written", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "repocausal-admin-audit-"));
    tempDirs.push(root);
    const previous = process.env.REPOCAUSAL_EVIDENCE_LEDGER;
    const invalidTarget = path.join(root, "ledger-directory");
    await fs.mkdir(invalidTarget);
    process.env.REPOCAUSAL_EVIDENCE_LEDGER = invalidTarget;
    try {
      const result = await recordAdminChange({ kind: "tenant-policy-update", actor: "admin@example.com", tenant: "acme", subject: "tenant-policy", payload: {} });
      expect(result).toMatchObject({ recorded: false, sequence: null });
      expect(result.error).toBeTruthy();
    } finally {
      if (previous === undefined) delete process.env.REPOCAUSAL_EVIDENCE_LEDGER; else process.env.REPOCAUSAL_EVIDENCE_LEDGER = previous;
    }
  });
});
