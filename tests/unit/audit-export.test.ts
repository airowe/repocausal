import { afterEach, describe, expect, it } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { IncidentInbox } from "@/lib/intake/store";
import { normalizeIncident } from "@/lib/intake/normalize";
import { auditToMarkdown, collectAuditEntries } from "@/lib/audit/export";
import { EvidenceLedger } from "@/lib/audit/evidence-ledger";

const tempDirs: string[] = [];
afterEach(async () => { await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true }))); });

describe("audit export", () => {
  it("combines status history and retention deletions", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "causehound-audit-"));
    tempDirs.push(root);
    const inbox = new IncidentInbox(root);
    const stored = await inbox.ingest(normalizeIncident("generic", { id: "a-1", title: "Audit me", summary: "status" }), {});
    await inbox.updateStatus(stored.id, "triaged", "responder@example.com");
    const file = path.join(root, "incidents", `${stored.id}.json`);
    const record = JSON.parse(await fs.readFile(file, "utf8"));
    record.lastSeenAt = new Date(Date.now() - 10 * 86_400_000).toISOString();
    await fs.writeFile(file, JSON.stringify(record));
    const previousLedger = process.env.CAUSEHOUND_EVIDENCE_LEDGER;
    process.env.CAUSEHOUND_EVIDENCE_LEDGER = path.join(root, "ledger.jsonl");
    await new EvidenceLedger().append({ kind: "tenant-policy-update", actor: "admin@example.com", tenant: "acme", subject: "tenant-policy", payload: { retentionDays: 2 } });
    const statusEntries = await collectAuditEntries(root);
    if (previousLedger === undefined) delete process.env.CAUSEHOUND_EVIDENCE_LEDGER; else process.env.CAUSEHOUND_EVIDENCE_LEDGER = previousLedger;
    expect(statusEntries.some((entry) => entry.type === "evidence-ledger" && entry.tenant === "acme")).toBe(true);
    expect(statusEntries.some((entry) => entry.type === "incident-status" && entry.actor === "responder@example.com")).toBe(true);
    expect(await inbox.prune(1)).toBe(1);
    const entries = await collectAuditEntries(root);
    expect(entries.some((entry) => entry.type === "retention-deletion")).toBe(true);
    expect(auditToMarkdown(entries)).toContain("# Causehound audit export");
  });
});
