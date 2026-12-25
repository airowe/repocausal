import { afterEach, describe, expect, it } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { Pool } from "pg";
import { IncidentInbox, type IncidentStore } from "@/lib/intake/store";
import { PostgresIncidentStore, type SqlClient } from "@/lib/intake/postgres-store";
import { normalizeIncident } from "@/lib/intake/normalize";
import { DataCipher } from "@/lib/security/data-cipher";
import { closePostgresPool, getSqlClient } from "@/lib/db/postgres";

interface StoreFixture {
  tenant: string;
  store: IncidentStore;
  reopen: (cipher: DataCipher | null) => Promise<IncidentStore> | IncidentStore;
  raw: (id: string) => Promise<string>;
  cleanup: () => Promise<void>;
}

const cleanups: Array<() => Promise<void>> = [];
let currentCleanup: (() => Promise<void>) | null = null;
afterEach(async () => {
  if (currentCleanup) await currentCleanup();
  currentCleanup = null;
  await Promise.all(cleanups.splice(0).map((cleanup) => cleanup()));
});

async function filesystemFixture(cipher: DataCipher | null): Promise<StoreFixture> {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "causehound-contract-"));
  return {
    tenant: `contract-fs-${process.pid}-${Date.now()}`,
    store: new IncidentInbox(root, cipher),
    reopen: (next) => new IncidentInbox(root, next),
    raw: (id) => fs.readFile(path.join(root, "incidents", `${id}.json`), "utf8"),
    cleanup: async () => { await fs.rm(root, { recursive: true, force: true }); }
  };
}

async function postgresFixture(cipher: DataCipher | null): Promise<StoreFixture> {
  const db = new PGlite();
  const client: SqlClient = {
    query: async (text, values) => {
      const result = await db.query(text, values);
      return { rows: result.rows as never, rowCount: result.affectedRows ?? null };
    }
  };
  const store = new PostgresIncidentStore(client, cipher);
  await store.migrate();
  return {
    tenant: `contract-pglite-${process.pid}-${Date.now()}`,
    store,
    reopen: (next) => new PostgresIncidentStore(client, next),
    raw: async (id) => {
      const result = await db.query<{ document: unknown }>("SELECT document FROM causehound_incidents WHERE id=$1", [id]);
      return JSON.stringify(result.rows[0]?.document ?? null);
    },
    cleanup: async () => { await db.close(); }
  };
}

async function livePostgresFixture(cipher: DataCipher | null): Promise<StoreFixture> {
  const connectionString = process.env.CAUSEHOUND_TEST_POSTGRES_URL!;
  const pool = new Pool({ connectionString });
  const client = await getSqlClient(connectionString);
  if (!client) throw new Error("PostgreSQL client unavailable");
  const store = new PostgresIncidentStore(client, cipher);
  await store.migrate();
  const tenant = `contract-live-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  return {
    tenant,
    store,
    reopen: (next) => new PostgresIncidentStore(client, next),
    raw: async (id) => {
      const result = await pool.query<{ document: unknown }>("SELECT document FROM causehound_incidents WHERE id=$1", [id]);
      return JSON.stringify(result.rows[0]?.document ?? null);
    },
    cleanup: async () => {
      const like = `${tenant}%`;
      await pool.query("DELETE FROM causehound_incidents WHERE tenant LIKE $1", [like]).catch(() => undefined);
      await pool.query("DELETE FROM causehound_tenant_archives WHERE tenant LIKE $1", [like]).catch(() => undefined);
      await pool.query("DELETE FROM causehound_audit_deletions WHERE tenant LIKE $1", [like]).catch(() => undefined);
      await pool.query("DELETE FROM causehound_audit_tenant_deletions WHERE tenant LIKE $1", [like]).catch(() => undefined);
      await pool.query("DELETE FROM causehound_audit_tenant_restorations WHERE tenant LIKE $1", [like]).catch(() => undefined);
      await closePostgresPool(connectionString);
      await pool.end();
    }
  };
}

function registerContract(name: string, createFixture: (cipher: DataCipher | null) => Promise<StoreFixture>, skip = false): void {
  describe.skipIf(skip)(`${name} incident store contract`, () => {
    const setup = async (cipher: DataCipher | null): Promise<StoreFixture> => {
      const fixture = await createFixture(cipher);
      currentCleanup = fixture.cleanup;
      return fixture;
    };

    it("ingests, accumulates events and isolates tenants", async () => {
      const fixture = await setup(null);
      const { tenant, store } = fixture;
      const signal = normalizeIncident("generic", { id: "event-1", title: "First failure", severity: "high" });
      const first = await store.ingest(signal, { id: "event-1" }, tenant);
      expect(first).toMatchObject({ occurrences: 1, status: "new", tenant });
      expect(first.events).toHaveLength(1);
      const second = await store.ingest(signal, { id: "event-1", retry: true }, tenant);
      expect(second.id).toBe(first.id);
      expect(second.occurrences).toBe(2);
      expect(second.events).toHaveLength(2);
      expect((await store.counts()).filter((row) => row.tenant === tenant)).toEqual([{ tenant, status: "new", source: "generic", count: 1 }]);

      const other = await store.ingest(signal, { id: "event-1" }, `${tenant}-other`);
      expect(other.id).not.toBe(first.id);
      expect(await store.get(first.id, `${tenant}-other`)).toBeNull();
      expect((await store.list(10, { tenant })).map((item) => item.id)).toEqual([first.id]);
      expect((await store.counts()).filter((row) => row.tenant === tenant || row.tenant === `${tenant}-other`)).toEqual([
        { tenant, status: "new", source: "generic", count: 1 },
        { tenant: `${tenant}-other`, status: "new", source: "generic", count: 1 }
      ]);
    }, 30_000);

    it("keeps lifecycle, collaboration, severity and tag mutations in parity", async () => {
      const fixture = await setup(null);
      const { tenant, store } = fixture;
      const stored = await store.ingest(normalizeIncident("generic", { id: "collab-1", title: "Collaboration incident" }), { id: "collab-1" }, tenant);

      expect(await store.acknowledge(stored.id, "alice", tenant, "alice@example.com")).toMatchObject({
        status: "investigating",
        assignee: "alice@example.com",
        acknowledgedBy: "alice"
      });
      expect((await store.updateSeverity(stored.id, "critical", "alice", tenant))?.severity).toBe("critical");
      expect((await store.updateTags(stored.id, { team: "platform" }, [], "alice", tenant))?.tags).toEqual({ team: "platform" });
      expect((await store.updateTags(stored.id, {}, ["team"], "alice", tenant))?.tags).toEqual({});
      expect((await store.assign(stored.id, "bob@example.com", "alice", tenant))?.assignee).toBe("bob@example.com");
      const noted = await store.addNote(stored.id, "Checked the cache path", "alice", tenant);
      expect(noted?.notes).toMatchObject([{ by: "alice", body: "Checked the cache path" }]);
      expect((await store.escalate(stored.id, "oncall@example.com", "urgent", "alice", tenant))?.assignee).toBe("oncall@example.com");
      expect(await store.updateStatus(stored.id, "resolved", "alice", tenant)).toMatchObject({ status: "resolved", resolvedBy: "alice" });
      expect(await store.get(stored.id, "some-other-tenant")).toBeNull();
      expect((await store.counts()).filter((row) => row.tenant === tenant)).toEqual([{ tenant, status: "resolved", source: "generic", count: 1 }]);
    }, 30_000);

    it("merges incidents and splits events consistently", async () => {
      const fixture = await setup(null);
      const { tenant, store } = fixture;
      const target = await store.ingest(normalizeIncident("generic", { id: "target", title: "Target incident" }), { id: "target" }, tenant);
      const source = await store.ingest(normalizeIncident("generic", { id: "source", title: "Source incident" }), { id: "source" }, tenant);

      const merged = await store.merge(source.id, target.id, "alice", tenant);
      expect(merged?.occurrences).toBe(2);
      expect(merged?.events).toHaveLength(2);
      expect(merged?.title).toBe("Target incident");
      expect(Date.parse(merged!.lastSeenAt)).toBeGreaterThanOrEqual(Date.parse(source.lastSeenAt));
      expect(await store.get(source.id, tenant)).toMatchObject({ mergedInto: target.id, status: "ignored" });
      expect(await store.merge(source.id, target.id, "alice", tenant)).toBeNull();

      const stored = (await store.get(target.id, tenant))!;
      const detached = await store.split(target.id, [stored.events[1].id], "alice", tenant);
      expect(detached).not.toBeNull();
      expect(detached!.id).not.toBe(target.id);
      expect(detached!.events).toHaveLength(1);
      expect(detached!.status).toBe("new");
      const remaining = (await store.get(target.id, tenant))!;
      expect(remaining.events).toHaveLength(1);
      expect(remaining.occurrences).toBe(1);
      expect(await store.split(target.id, ["missing-event"], "alice", tenant)).toBeNull();
      expect(await store.split("0000000000000000", [stored.events[0].id], "alice", tenant)).toBeNull();
      const recurrence = await store.ingest(normalizeIncident("generic", { id: "source", title: "Source incident" }), { id: "source" }, tenant);
      expect(recurrence.id).toBe(target.id);
      expect(recurrence.mergedInto).toBeNull();
    }, 30_000);


    it("supports offset paging and tenant-scoped counts", async () => {
      const fixture = await setup(null);
      const { tenant, store } = fixture;
      for (let index = 0; index < 3; index += 1) {
        await store.ingest(normalizeIncident("generic", { id: `paging-${index}`, title: `Paging ${index}` }), { id: `paging-${index}` }, tenant);
      }
      await store.ingest(normalizeIncident("generic", { id: "paging-other", title: "Other" }), { id: "paging-other" }, `${tenant}-other`);
      expect(await store.count({ tenant })).toBe(3);
      expect(await store.count({ tenant: `${tenant}-other` })).toBe(1);
      expect(await store.list(2, { tenant, offset: 1 })).toHaveLength(2);
      expect(await store.list(2, { tenant, offset: 99 })).toEqual([]);
      expect((await store.list(10, { tenant })).every((item) => item.tenant === tenant)).toBe(true);
    }, 30_000);

    it("encrypts stored content, rotates to a new primary key and keeps tenant archives restorable", async () => {
      const oldKey = randomBytes(32);
      const newKey = randomBytes(32);
      const fixture = await setup(new DataCipher(oldKey));
      const { tenant, store } = fixture;
      const stored = await store.ingest(normalizeIncident("generic", { id: "encrypted-1", title: "Sensitive title", description: "Sensitive body", url: "https://alerts.example/incidents/1" }), { id: "encrypted-1" }, tenant);
      const raw = await fixture.raw(stored.id);
      expect(raw).not.toContain("Sensitive title");
      expect(raw).not.toContain("Sensitive body");

      const rotating = await fixture.reopen(new DataCipher([newKey, oldKey]));
      expect(await rotating.rotateEncryption(tenant)).toBe(1);
      const withNewKey = await fixture.reopen(new DataCipher(newKey));
      expect((await withNewKey.get(stored.id, tenant))?.title).toBe("Sensitive title");
      const withOldKeyOnly = await fixture.reopen(new DataCipher(oldKey));
      await expect(withOldKeyOnly.get(stored.id, tenant)).rejects.toThrow();

      const deleted = await withNewKey.deleteTenant(tenant, "alice");
      expect(deleted).toMatchObject({ deleted: 1 });
      expect(await withNewKey.exportTenant(tenant)).toHaveLength(0);
      const archiveId = deleted.archivePath!.split("/").at(-1)!;
      expect(await withNewKey.listTenantArchives(tenant)).toMatchObject([{ id: archiveId, documentCount: 1 }]);
      expect(await withNewKey.restoreTenantArchive(archiveId, tenant, "alice")).toMatchObject({ restored: 1, skipped: 0 });
      expect((await withNewKey.exportTenant(tenant))[0].title).toBe("Sensitive title");
    }, 30_000);
  });
}

registerContract("filesystem", filesystemFixture);
registerContract("postgres", postgresFixture);
registerContract("live-postgres", livePostgresFixture, !process.env.CAUSEHOUND_TEST_POSTGRES_URL);
