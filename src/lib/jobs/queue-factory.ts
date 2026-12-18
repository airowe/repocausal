import type { Pool } from "pg";
import { FileJobQueue, type DurableJobQueue } from "./durable-queue";
import { PostgresJobQueue } from "./postgres-queue";
import type { SqlClient } from "@/lib/intake/postgres-store";

const pools = new Map<string, Pool>();
const migrated = new Set<string>();

export async function getJobQueue(): Promise<DurableJobQueue> {
  const url = process.env.REPOCAUSAL_POSTGRES_URL;
  if (!url) return new FileJobQueue();
  let pool = pools.get(url);
  if (!pool) {
    const { Pool: PgPool } = await import("pg");
    pool = new PgPool({ connectionString: url, max: Number(process.env.REPOCAUSAL_POSTGRES_POOL_SIZE ?? 10) });
    pools.set(url, pool);
  }
  const activePool = pool;
  const client: SqlClient = { query: (text, values) => activePool.query(text, values as unknown[]) as never };
  const queue = new PostgresJobQueue(client);
  if (!migrated.has(url)) { await queue.migrate(); migrated.add(url); }
  return queue;
}
