import { describe, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import type { SqlClient } from "@/lib/db/postgres";
import { runMigrations } from "@/lib/db/migrations";

describe("versioned PostgreSQL migrations", () => {
  it("applies each namespace migration once under an advisory lock", async () => {
    const db = new PGlite();
    const client: SqlClient = { query: async (text, values) => { const result = await db.query(text, values); return { rows: result.rows as never, rowCount: result.affectedRows ?? null }; } };
    const migrations = [
      { version: "001-create", statements: ["CREATE TABLE audit_fixture (id integer PRIMARY KEY)"] },
      { version: "002-insert", statements: ["INSERT INTO audit_fixture (id) VALUES (1)"] }
    ];
    try {
      await runMigrations(client, "audit-fixture", migrations);
      await runMigrations(client, "audit-fixture", migrations);
      expect((await db.query("SELECT count(*)::int AS count FROM audit_fixture")).rows).toEqual([{ count: 1 }]);
      expect((await db.query("SELECT version FROM causehound_schema_migrations WHERE namespace='audit-fixture' ORDER BY version")).rows).toEqual([{ version: "001-create" }, { version: "002-insert" }]);
    } finally {
      await db.close();
    }
  }, 30_000);

  it("serializes every namespace behind the same schema lock before creating the shared migration table", async () => {
    const calls: Array<{ text: string; values?: unknown[] }> = [];
    const query = async (text: string, values?: unknown[]) => {
      calls.push({ text, values });
      return { rows: [], rowCount: 0 };
    };
    const client: SqlClient = {
      query,
      transaction: async (operation) => operation({ query })
    };
    await runMigrations(client, "causehound-incidents", []);
    await runMigrations(client, "causehound-jobs", []);
    const locks = calls.filter((call) => call.text.includes("pg_advisory_xact_lock"));
    expect(locks).toHaveLength(2);
    expect(locks[0].values).toEqual(locks[1].values);
    expect(calls[0].text).toContain("pg_advisory_xact_lock");
    expect(calls[1].text).toContain("CREATE TABLE IF NOT EXISTS causehound_schema_migrations");
  });
});
