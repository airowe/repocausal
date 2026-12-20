import type { Pool } from "pg";

export interface SqlResult<T = Record<string, unknown>> {
  rows: T[];
  rowCount: number | null;
}

export interface SqlClient {
  query<T = Record<string, unknown>>(text: string, values?: unknown[]): Promise<SqlResult<T>>;
}

const pools = new Map<string, Pool>();

export async function getPostgresPool(url = process.env.REPOCAUSAL_POSTGRES_URL): Promise<Pool | null> {
  if (!url) return null;
  const existing = pools.get(url);
  if (existing) return existing;
  const { Pool: PgPool } = await import("pg");
  const pool = new PgPool({
    connectionString: url,
    max: Number(process.env.REPOCAUSAL_POSTGRES_POOL_SIZE ?? 10)
  });
  pools.set(url, pool);
  return pool;
}

export async function getSqlClient(url = process.env.REPOCAUSAL_POSTGRES_URL): Promise<SqlClient | null> {
  const pool = await getPostgresPool(url);
  if (!pool) return null;
  return { query: (text, values) => pool.query(text, values as unknown[]) as never };
}

export async function closePostgresPool(url: string): Promise<void> {
  const pool = pools.get(url);
  if (!pool) return;
  pools.delete(url);
  await pool.end();
}

export async function closeAllPostgresPools(): Promise<void> {
  await Promise.all([...pools.values()].map((pool) => pool.end()));
  pools.clear();
}
