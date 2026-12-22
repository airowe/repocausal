import type { Pool } from "pg";
import { runtimeConfig, runtimeEnv } from "@/lib/runtime/config";

export interface SqlResult<T = Record<string, unknown>> {
  rows: T[];
  rowCount: number | null;
}

export interface SqlClient {
  query<T = Record<string, unknown>>(text: string, values?: unknown[]): Promise<SqlResult<T>>;
  transaction?<T>(operation: (client: SqlClient) => Promise<T>): Promise<T>;
}

const pools = new Map<string, Pool>();

export async function getPostgresPool(url = runtimeEnv("CAUSEHOUND_POSTGRES_URL")): Promise<Pool | null> {
  if (!url) return null;
  const existing = pools.get(url);
  if (existing) return existing;
  const { Pool: PgPool } = await import("pg");
  const config = runtimeConfig();
  const pool = new PgPool({
    connectionString: url,
    max: config.postgres.poolSize,
    connectionTimeoutMillis: config.postgres.connectTimeoutMs,
    query_timeout: config.postgres.queryTimeoutMs,
    statement_timeout: config.postgres.queryTimeoutMs
  });
  pool.on("error", (error) => {
    console.error(`[postgres] idle client error: ${error.message}`);
  });
  pools.set(url, pool);
  return pool;
}

export async function getSqlClient(url = runtimeEnv("CAUSEHOUND_POSTGRES_URL")): Promise<SqlClient | null> {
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
