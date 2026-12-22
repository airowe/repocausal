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
});
