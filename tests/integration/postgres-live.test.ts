import { describe, expect, it } from "vitest";
import { Pool } from "pg";
import { PostgresIncidentStore } from "@/lib/intake/postgres-store";
import { closePostgresPool, getSqlClient } from "@/lib/db/postgres";
import { normalizeIncident } from "@/lib/intake/normalize";

const connectionString = process.env.CAUSEHOUND_TEST_POSTGRES_URL;
const tenant = `live-${process.pid}-${Date.now()}`;

describe.skipIf(!connectionString)("live PostgreSQL incident store", () => {
  it("migrates, isolates tenants, updates, exports and archive-deletes", async () => {
    const pool = new Pool({ connectionString });
    const client = await getSqlClient(connectionString);
    if (!client) throw new Error("PostgreSQL client unavailable");
    const store = new PostgresIncidentStore(client);
    try {
      await store.migrate();
      const stored = await store.ingest(normalizeIncident("generic", { id: "live-1", title: "Live PostgreSQL incident" }), {}, tenant);
      expect((await store.get(stored.id, tenant))?.title).toBe("Live PostgreSQL incident");
      expect(await store.get(stored.id, "another-tenant")).toBeNull();
      expect(await store.acknowledge!(stored.id, "live-ack", tenant, "live@example.com")).toMatchObject({ status: "investigating", acknowledgedBy: "live-ack", assignee: "live@example.com" });
      expect((await store.escalate!(stored.id, "secondary@example.com", "live escalation", "live-esc", tenant))?.escalations).toHaveLength(1);
      expect(await store.updateStatus(stored.id, "resolved", "live-resolve", tenant)).toMatchObject({ status: "resolved", resolvedBy: "live-resolve" });
      expect((await store.updateStatus(stored.id, "triaged", "live-test", tenant))?.resolvedAt).toBeNull();
      expect(await store.exportTenant(tenant)).toHaveLength(1);
      const deleted = await store.deleteTenant(tenant, "live-test");
      expect(deleted.deleted).toBe(1);
      expect(deleted.archivePath).toContain("causehound_tenant_archives");
      expect(await store.exportTenant(tenant)).toHaveLength(0);
    } finally {
      await pool.query("DELETE FROM causehound_incidents WHERE tenant=$1", [tenant]);
      await pool.query("DELETE FROM causehound_tenant_archives WHERE tenant=$1", [tenant]);
      await pool.query("DELETE FROM causehound_audit_tenant_deletions WHERE tenant=$1", [tenant]);
      if (connectionString) await closePostgresPool(connectionString);
      await pool.end();
    }
  }, 30_000);
});
