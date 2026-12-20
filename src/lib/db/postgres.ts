import type { Pool } from "pg";

export interface SqlResult<T = Record<string, unknown>> {
  rows: T[];
  rowCount: number | null;
}

export interface SqlClient {
  query<T = Record<string, unknown>>(text: string, values?: unknown[]): Promise<SqlResult<T>>;
  transaction?<T>(operation: (client: SqlClient) => Promise<T>): Promise<T>;
}

const pools = new Map<string, Pool>();

export async function getPostgresPool(url = process.env.REPOCAUSAL_POSTGRES_URL): Promise<Pool | null> {
  if (!url) return null;
  const existing = pools.get(url);
  if (existing) return existing;
  const { Pool: PgPool } = await import("pg");
  const pool = new PgPool({
    connectionString: url,
    max: positiveSetting("REPOCAUSAL_POSTGRES_POOL_SIZE", 10),
    connectionTimeoutMillis: positiveSetting("REPOCAUSAL_POSTGRES_CONNECT_TIMEOUT_MS", 5_000),
    query_timeout: positiveSetting("REPOCAUSAL_POSTGRES_QUERY_TIMEOUT_MS", 10_000),
    statement_timeout: positiveSetting("REPOCAUSAL_POSTGRES_QUERY_TIMEOUT_MS", 10_000)
  });
  pools.set(url, pool);
  return pool;
}

export async function getSqlClient(url = process.env.REPOCAUSAL_POSTGRES_URL): Promise<SqlClient | null> {
  const pool = await getPostgresPool(url);
  if (!pool) return null;
  return {
    query: (text, values) => pool.query(text, values as unknown[]) as never,
    async transaction<T>(operation: (client: SqlClient) => Promise<T>): Promise<T> {
      const connection = await pool.connect();
      const client: SqlClient = { query: (text, values) => connection.query(text, values as unknown[]) as never };
      try {
        await connection.query("BEGIN");
        const result = await operation(client);
        await connection.query("COMMIT");
        return result;
      } catch (error) {
        await connection.query("ROLLBACK").catch(() => undefined);
        throw error;
      } finally {
        connection.release();
      }
    }
  };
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

function positiveSetting(name: string, fallback: number): number {
  const value = Number(process.env[name] ?? fallback);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}
