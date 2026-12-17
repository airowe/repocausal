import { IncidentInbox, type IncidentStore } from "./store";
import { PostgresIncidentStore, type SqlClient } from "./postgres-store";
import type { Pool } from "pg";
import { regionSettings } from "@/lib/runtime/regions";
import { getTenantPolicy } from "@/lib/tenants/policy";

const pools = new Map<string, Pool>();
const migrated = new Set<string>();

export async function getIncidentStore(tenant?: string): Promise<IncidentStore> {
  const policy = tenant ? await getTenantPolicy(tenant) : {};
  const settings = regionSettings(tenant, policy.region);
  if (!settings.postgresUrl) return new IncidentInbox(settings.inboxDir ?? undefined);
  let pool = pools.get(settings.postgresUrl);
  if (!pool) {
    const { Pool: PgPool } = await import("pg");
    pool = new PgPool({ connectionString: settings.postgresUrl, max: Number(process.env.REPOCAUSAL_POSTGRES_POOL_SIZE ?? 10) });
    pools.set(settings.postgresUrl, pool);
  }
  const activePool = pool;
  const client: SqlClient = {
    query: (text, values) => activePool.query(text, values as unknown[]) as never
  };
  const store = new PostgresIncidentStore(client);
  if (!migrated.has(settings.postgresUrl)) {
    await store.migrate();
    migrated.add(settings.postgresUrl);
  }
  return store;
}
