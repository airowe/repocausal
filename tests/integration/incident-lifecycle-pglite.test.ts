import { describe, expect, it } from "vitest";
import { randomBytes } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { PostgresIncidentStore, type SqlClient } from "@/lib/intake/postgres-store";
import { normalizeIncident } from "@/lib/intake/normalize";
import { DataCipher } from "@/lib/security/data-cipher";
import { buildTriage } from "@/lib/intake/store";
import { incidentIdForDedupeKey, legacyIncidentDedupeKey } from "@/lib/intake/identity";

describe("embedded PostgreSQL incident lifecycle", () => {
  it("persists acknowledgement, escalation, resolution and merge-safe fields with encryption", async () => {
    const db = new PGlite();
    const client: SqlClient = { query: async (text, values) => { const result = await db.query(text, values); return { rows: result.rows as never, rowCount: result.affectedRows ?? null }; } };
    const cipher = new DataCipher(randomBytes(32));
    const store = new PostgresIncidentStore(client, cipher);
    const tenant = `lifecycle-${process.pid}`;
    try {
      await store.migrate();
      const signal = normalizeIncident("generic", { id: "pg-lifecycle-1", title: "Encrypted lifecycle incident", description: "Pager fired" });
      const created = await store.ingest(signal, {}, tenant);
      expect(created).toMatchObject({ acknowledgedAt: null, acknowledgedBy: null, escalations: [], resolvedAt: null, resolvedBy: null });
      const acknowledged = await store.acknowledge!(created.id, "alice", tenant, "alice@example.com");
      expect(acknowledged).toMatchObject({ status: "investigating", acknowledgedBy: "alice", assignee: "alice@example.com" });
      const escalationReason = "Customer credential exposure found";
      const escalated = await store.escalate!(created.id, "security-oncall@example.com", escalationReason, "bob", tenant);
      expect(escalated?.escalations[0]).toMatchObject({ target: "security-oncall@example.com", reason: escalationReason, by: "bob" });
      expect(await store.escalate!(created.id, "other", null, "mallory", "other-tenant")).toBeNull();
      expect(await store.acknowledge!(created.id, "mallory", "other-tenant")).toBeNull();
      const resolved = await store.updateStatus(created.id, "resolved", "carol", tenant);
      expect(resolved).toMatchObject({ status: "resolved", resolvedBy: "carol" });
      expect(resolved?.resolvedAt).toBeTruthy();
      const raw = await db.query<{ document: string }>("SELECT document::text FROM repocausal_incidents WHERE id=$1", [created.id]);
      expect(raw.rows[0].document).not.toContain("Encrypted lifecycle incident");
      expect(raw.rows[0].document).not.toContain(escalationReason);
      expect(raw.rows[0].document).toContain("__repocausal_encrypted");
      const repeated = await store.ingest(signal, { replayMarker: "second" }, tenant);
      expect(repeated).toMatchObject({ status: "resolved", acknowledgedBy: "alice", resolvedBy: "carol" });
      expect(repeated.escalations).toHaveLength(1);
      expect(repeated.escalations[0].reason).toBe(escalationReason);
      expect((await store.updateStatus(created.id, "triaged", "carol", tenant))?.resolvedAt).toBeNull();
      const column = await db.query<{ status: string }>("SELECT status FROM repocausal_incidents WHERE id=$1", [created.id]);
      expect(column.rows[0].status).toBe("triaged");
    } finally {
      await db.close();
    }
  }, 30_000);

  it("upgrades a legacy row without lifecycle fields on repeated ingest", async () => {
    const db = new PGlite();
    const client: SqlClient = { query: async (text, values) => { const result = await db.query(text, values); return { rows: result.rows as never, rowCount: result.affectedRows ?? null }; } };
    const store = new PostgresIncidentStore(client);
    const tenant = `legacy-lifecycle-${process.pid}`;
    try {
      await store.migrate();
      const signal = normalizeIncident("generic", { id: "legacy-1", title: "Legacy incident" });
      const legacyKey = legacyIncidentDedupeKey(signal);
      const legacyId = incidentIdForDedupeKey(legacyKey);
      const now = new Date().toISOString();
      const legacyDocument = {
        ...signal, id: legacyId, tenant, dedupeKey: legacyKey, rawPayloadHash: "legacy", receivedAt: now,
        firstSeenAt: now, lastSeenAt: now, occurrences: 1, events: [], status: "new", mergedInto: null,
        assignee: null, notes: [], statusHistory: [{ status: "new", at: now, by: "webhook" }], triage: buildTriage(signal)
      };
      await db.query(
        "INSERT INTO repocausal_incidents (id,tenant,dedupe_key,source,status,merged_into,last_seen_at,document) VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb)",
        [legacyId, tenant, legacyKey, signal.source, "new", null, now, JSON.stringify(legacyDocument)]
      );
      const repeated = await store.ingest(signal, {}, tenant);
      expect(repeated).toMatchObject({ id: legacyId, occurrences: 2, escalations: [], acknowledgedAt: null, resolvedAt: null });
    } finally {
      await db.close();
    }
  }, 30_000);
});
