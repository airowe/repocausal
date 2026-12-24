import { afterEach, describe, expect, it } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { IncidentInbox } from "@/lib/intake/store";
import { normalizeIncident } from "@/lib/intake/normalize";

const tempDirs: string[] = [];
afterEach(async () => { await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true }))); });

describe("file incident list index", () => {
  it("tracks mutations and reconciles externally added or removed incident files", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "causehound-incident-index-"));
    tempDirs.push(root);
    const inbox = new IncidentInbox(root, null);
    const first = await inbox.ingest(normalizeIncident("generic", { id: "index-1", title: "First" }), { id: "index-1" }, "acme");
    const second = await inbox.ingest(normalizeIncident("generic", { id: "index-2", title: "Second" }), { id: "index-2" }, "acme");
    expect((await inbox.list(10, { tenant: "acme" })).map((item) => item.id)).toEqual([second.id, first.id]);
    expect(await inbox.counts()).toEqual([{ tenant: "acme", status: "new", source: "generic", count: 2 }]);

    await inbox.updateStatus(first.id, "investigating", "alice", "acme");
    expect(await inbox.counts()).toEqual([
      { tenant: "acme", status: "new", source: "generic", count: 1 },
      { tenant: "acme", status: "investigating", source: "generic", count: 1 }
    ]);

    const incidentsDir = path.join(root, "incidents");
    await fs.rm(path.join(incidentsDir, `${second.id}.json`), { force: true });
    const external = {
      ...first,
      id: "abcdef0123456789",
      tenant: "beta",
      dedupeKey: "f".repeat(64),
      source: "sentry" as const,
      title: "External",
      status: "triaged" as const
    };
    await fs.writeFile(path.join(incidentsDir, `${external.id}.json`), JSON.stringify(external), { mode: 0o600 });

    const listed = await inbox.list(10, { includeMerged: true });
    expect(listed.map((item) => item.id).sort()).toEqual([external.id, first.id].sort());
    expect(await inbox.counts()).toEqual([
      { tenant: "acme", status: "investigating", source: "generic", count: 1 },
      { tenant: "beta", status: "triaged", source: "sentry", count: 1 }
    ]);

    await inbox.deleteTenant("beta", "alice");
    expect((await inbox.list(10, { includeMerged: true })).map((item) => item.id)).toEqual([first.id]);
  });

  it("uses the shared contract for PostgreSQL counts as well", async () => {
    const { PGlite } = await import("@electric-sql/pglite");
    const { PostgresIncidentStore } = await import("@/lib/intake/postgres-store");
    const db = new PGlite();
    try {
      const client = {
        query: async (text: string, values?: unknown[]) => {
          const result = await db.query(text, values);
          return { rows: result.rows as never, rowCount: result.affectedRows ?? null };
        }
      };
      const store = new PostgresIncidentStore(client);
      await store.migrate();
      await store.ingest(normalizeIncident("generic", { id: "pg-count-1", title: "One" }), { id: "pg-count-1" }, "acme");
      await store.ingest(normalizeIncident("generic", { id: "pg-count-2", title: "Two" }), { id: "pg-count-2" }, "acme");
      await store.ingest(normalizeIncident("generic", { id: "pg-count-3", title: "Three" }), { id: "pg-count-3" }, "beta");
      expect(await store.counts()).toEqual([
        { tenant: "acme", status: "new", source: "generic", count: 2 },
        { tenant: "beta", status: "new", source: "generic", count: 1 }
      ]);
    } finally {
      await db.close();
    }
  }, 30_000);
});
