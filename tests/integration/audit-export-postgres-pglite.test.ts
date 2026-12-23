import { afterEach, describe, expect, it } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { PostgresIncidentStore, type SqlClient } from "@/lib/intake/postgres-store";
import { normalizeIncident } from "@/lib/intake/normalize";
import { EvidenceLedger } from "@/lib/audit/evidence-ledger";
import { collectAuditEntries } from "@/lib/audit/export";

const tempDirs: string[] = [];
afterEach(async () => { await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true }))); });

describe("PostgreSQL audit export", () => {
  it("includes incident history and retention deletions from the active store and scopes by tenant", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "causehound-audit-pglite-"));
    tempDirs.push(root);
    const ledgerFile = path.join(root, "ledger.jsonl");
    const previous = process.env.CAUSEHOUND_EVIDENCE_LEDGER;
    process.env.CAUSEHOUND_EVIDENCE_LEDGER = ledgerFile;
    const db = new PGlite();
    const client: SqlClient = {
      query: async (text, values) => {
        const result = await db.query(text, values);
        return { rows: result.rows as never, rowCount: result.affectedRows ?? null };
      }
    };
    const tenant = `audit-acme-${process.pid}`;
    const other = `audit-beta-${process.pid}`;
    try {
      const store = new PostgresIncidentStore(client);
      await store.migrate();
      const acmeLive = await store.ingest(normalizeIncident("generic", { id: "acme-live", title: "Acme live" }), {}, tenant);
      const acmeOld = await store.ingest(normalizeIncident("generic", { id: "acme-old", title: "Acme old" }), {}, tenant);
      const betaLive = await store.ingest(normalizeIncident("generic", { id: "beta-live", title: "Beta live" }), {}, other);
      await store.updateStatus(acmeLive.id, "triaged", "acme-admin", tenant);
      await store.updateStatus(betaLive.id, "triaged", "beta-admin", other);
      await db.query("UPDATE causehound_incidents SET last_seen_at=now()-interval '10 days' WHERE id=$1", [acmeOld.id]);
      expect(await store.prune(1, tenant)).toBe(1);
      expect(await store.listRetentionDeletions(tenant)).toMatchObject([{ incidentId: acmeOld.id, tenant }]);
      expect(await store.listRetentionDeletions(other)).toEqual([]);

      const ledger = new EvidenceLedger();
      await ledger.append({ kind: "review", actor: "acme-admin", tenant, subject: acmeLive.id, payload: { tenant } });
      await ledger.append({ kind: "review", actor: "beta-admin", tenant: other, subject: betaLive.id, payload: { tenant: other } });

      const acmeAudit = await collectAuditEntries({ store, tenant });
      expect(acmeAudit.some((entry) => entry.type === "incident-status" && entry.tenant === tenant && entry.status === "triaged")).toBe(true);
      expect(acmeAudit.some((entry) => entry.type === "retention-deletion" && entry.incidentId === acmeOld.id && entry.tenant === tenant)).toBe(true);
      expect(acmeAudit.some((entry) => entry.type === "evidence-ledger" && entry.tenant === tenant)).toBe(true);
      expect(acmeAudit.every((entry) => entry.tenant === tenant)).toBe(true);

      const betaAudit = await collectAuditEntries({ store, tenant: other });
      expect(betaAudit.some((entry) => entry.tenant === tenant)).toBe(false);
      expect(betaAudit.some((entry) => entry.type === "incident-status" && entry.tenant === other)).toBe(true);
      expect(betaAudit.some((entry) => entry.type === "evidence-ledger" && entry.tenant === other)).toBe(true);
    } finally {
      await db.close();
      if (previous === undefined) delete process.env.CAUSEHOUND_EVIDENCE_LEDGER;
      else process.env.CAUSEHOUND_EVIDENCE_LEDGER = previous;
    }
  }, 30_000);
});
