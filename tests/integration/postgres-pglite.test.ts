import { describe, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { PostgresIncidentStore, type SqlClient } from "@/lib/intake/postgres-store";
import { normalizeIncident } from "@/lib/intake/normalize";
import { DataCipher } from "@/lib/security/data-cipher";
import { randomBytes } from "node:crypto";

describe("embedded PostgreSQL incident store", () => {
  it("runs migration, isolation, status, export and archive deletion", async () => {
    const db = new PGlite();
    const client: SqlClient = {
      query: async (text, values) => {
        const result = await db.query(text, values);
        return { rows: result.rows as never, rowCount: result.affectedRows ?? null };
      }
    };
    const store = new PostgresIncidentStore(client);
    const tenant = `pglite-${process.pid}`;
    try {
      await store.migrate();
      const stored = await store.ingest(normalizeIncident("generic", { id: "pg-1", title: "Embedded PostgreSQL incident" }), {}, tenant);
      expect((await store.get(stored.id, tenant))?.title).toBe("Embedded PostgreSQL incident");
      expect(await store.get(stored.id, "other")).toBeNull();
      const otherTenant = `${tenant}-other`;
      const other = await store.ingest(normalizeIncident("generic", { id: "pg-1", title: "Embedded PostgreSQL incident" }), {}, otherTenant);
      expect(other.id).not.toBe(stored.id);
      expect((await store.get(other.id, otherTenant))?.tenant).toBe(otherTenant);
      expect(await store.get(stored.id, otherTenant)).toBeNull();
      expect((await store.updateStatus(stored.id, "triaged", "pglite", tenant))?.status).toBe("triaged");
      expect(await store.exportTenant(tenant)).toHaveLength(1);
      const deleted = await store.deleteTenant(tenant, "pglite");
      expect(deleted.deleted).toBe(1);
      expect(deleted.archivePath).toContain("causehound_tenant_archives");
      expect(await store.exportTenant(tenant)).toHaveLength(0);
      const archiveId = deleted.archivePath!.split("/").at(-1)!;
      expect(await store.listTenantArchives(tenant)).toMatchObject([{ id: archiveId, documentCount: 1 }]);
      expect(await store.getTenantArchive(archiveId, tenant)).toMatchObject([{ tenant }]);
      expect(await store.restoreTenantArchive(archiveId, "other", "pglite")).toBeNull();
      expect(await store.restoreTenantArchive(archiveId, tenant, "pglite")).toMatchObject({ restored: 1, skipped: 0 });
      expect(await store.exportTenant(tenant)).toHaveLength(1);
      await db.query("UPDATE causehound_tenant_archives SET archived_at=now()-interval '10 days' WHERE id=$1", [archiveId]);
      expect(await store.pruneTenantArchives(1, tenant)).toBe(1);
      expect(await store.deleteTenant("no-such-tenant", "pglite")).toEqual({ deleted: 0, archivePath: null });
    } finally {
      await db.close();
    }
  }, 30_000);

  it("merges duplicates and round-trips customer-encrypted incidents", async () => {
    const db = new PGlite();
    const client: SqlClient = {
      query: async (text, values) => {
        const result = await db.query(text, values);
        return { rows: result.rows as never, rowCount: result.affectedRows ?? null };
      }
    };
    const tenant = `pglite-merge-${process.pid}`;
    try {
      const store = new PostgresIncidentStore(client, new DataCipher(randomBytes(32)));
      await store.migrate();
      const target = await store.ingest(normalizeIncident("generic", { id: "target", title: "Encrypted target" }), {}, tenant);
      const source = await store.ingest(normalizeIncident("generic", { id: "source", title: "Encrypted source" }), {}, tenant);
      expect((await store.get(target.id, tenant))?.title).toBe("Encrypted target");
      const merged = await store.merge(source.id, target.id, "admin", tenant);
      expect(merged?.occurrences).toBe(2);
      expect((await store.get(source.id, tenant))?.mergedInto).toBe(target.id);
      expect(await store.merge(source.id, target.id, "admin", tenant)).toBeNull();
      expect((await store.exportTenant(tenant)).length).toBe(2);
      const deleted = await store.deleteTenant(tenant, "admin");
      expect(deleted.deleted).toBe(2);
      const archiveId = deleted.archivePath!.split("/").at(-1)!;
      const rawArchive = await db.query<{ payload: unknown }>("SELECT payload FROM causehound_tenant_archives WHERE id=$1", [archiveId]);
      expect(JSON.stringify(rawArchive.rows[0].payload)).not.toContain("Encrypted target");
      const decoded = await store.getTenantArchive(archiveId, tenant) as Array<{ title: string }>;
      expect(decoded.map((item) => item.title).sort()).toEqual(["Encrypted source", "Encrypted target"]);
    } finally {
      await db.close();
    }
  }, 30_000);
});
