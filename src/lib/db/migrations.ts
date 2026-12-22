import { sha256 } from "@/lib/hash";
import type { SqlClient } from "./postgres";

export interface Migration {
  version: string;
  statements: string[];
}

const MIGRATION_TABLE = `
CREATE TABLE IF NOT EXISTS causehound_schema_migrations (
  namespace text NOT NULL,
  version text NOT NULL,
  applied_at timestamptz NOT NULL,
  PRIMARY KEY (namespace, version)
)`;

const MIGRATION_LOCK_NAMESPACE = "causehound:schema-migrations";

export async function runMigrations(db: SqlClient, namespace: string, migrations: Migration[]): Promise<void> {
  if (!namespace.trim()) throw new Error("Migration namespace is required");
  const ordered = [...migrations].sort((left, right) => left.version.localeCompare(right.version));
  if (new Set(ordered.map((migration) => migration.version)).size !== ordered.length) throw new Error("Migration versions must be unique");
  if (ordered.some((migration) => !/^[0-9A-Za-z._-]+$/.test(migration.version))) throw new Error("Migration version is invalid");
  const apply = async (client: SqlClient) => {
    // One lock for every namespace: concurrent first-time migrations must not race to create the shared table.
    await client.query("SELECT pg_advisory_xact_lock($1::bigint)", [advisoryKey(MIGRATION_LOCK_NAMESPACE)]);
    await client.query(MIGRATION_TABLE);
    const applied = await client.query<{ version: string }>("SELECT version FROM causehound_schema_migrations WHERE namespace=$1", [namespace]);
    const versions = new Set(applied.rows.map((row) => row.version));
    for (const migration of ordered) {
      if (versions.has(migration.version)) continue;
      for (const statement of migration.statements) {
        if (statement.trim()) await client.query(statement);
      }
      await client.query("INSERT INTO causehound_schema_migrations (namespace,version,applied_at) VALUES ($1,$2,now())", [namespace, migration.version]);
    }
  };
  if (db.transaction) return db.transaction(apply);
  await db.query("BEGIN");
  try {
    await apply(db);
    await db.query("COMMIT");
  } catch (error) {
    await db.query("ROLLBACK").catch(() => undefined);
    throw error;
  }
}

function advisoryKey(namespace: string): string {
  return BigInt(`0x${sha256(namespace).slice(0, 15)}`).toString();
}
