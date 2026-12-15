import { IncidentInbox } from "./store";
import { PostgresIncidentStore, type SqlClient } from "./postgres-store";
import type { Pool } from "pg";

let pool: Pool | null = null;
let migrated = false;

export async function getIncidentStore(): Promise<IncidentInbox | PostgresIncidentStore> {
  if (!process.env.REPOCAUSAL_POSTGRES_URL) return new IncidentInbox();
  if (!pool) {
    const { Pool: PgPool } = await import("pg");
    pool = new PgPool({ connectionString: process.env.REPOCAUSAL_POSTGRES_URL, max: Number(process.env.REPOCAUSAL_POSTGRES_POOL_SIZE ?? 10) });
  }
  const client: SqlClient = {
    query: (text, values) => pool!.query(text, values as unknown[]) as never
  };
  const store = new PostgresIncidentStore(client);
  if (!migrated) {
    await store.migrate();
    migrated = true;
  }
  return store;
}
