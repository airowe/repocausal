import { IncidentInbox, type IncidentStore } from "./store";
import { PostgresIncidentStore } from "./postgres-store";
import { getSqlClient } from "@/lib/db/postgres";
import { regionSettings } from "@/lib/runtime/regions";
import { getTenantPolicy } from "@/lib/tenants/policy";

const migrated = new Set<string>();

export async function getIncidentStore(tenant?: string): Promise<IncidentStore> {
  const policy = tenant ? await getTenantPolicy(tenant) : {};
  const settings = regionSettings(tenant, policy.region);
  if (!settings.postgresUrl) return new IncidentInbox(settings.inboxDir ?? undefined);
  const client = await getSqlClient(settings.postgresUrl);
  if (!client) return new IncidentInbox(settings.inboxDir ?? undefined);
  const store = new PostgresIncidentStore(client);
  if (!migrated.has(settings.postgresUrl)) {
    await store.migrate();
    migrated.add(settings.postgresUrl);
  }
  return store;
}
