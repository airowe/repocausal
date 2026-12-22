import { loadTenantPolicies } from "../src/lib/tenants/policy";
import { getIncidentStore } from "../src/lib/intake/store-factory";

const policies = await loadTenantPolicies();
const fallback = Number(process.env.CAUSEHOUND_INBOX_RETENTION_DAYS ?? 0);
const tenants = Object.keys(policies);
if (tenants.length === 0 && fallback >= 1) {
  const store = await getIncidentStore();
  console.log("default", { incidents: await store.prune(fallback), archives: await store.pruneTenantArchives(fallback) });
} else {
  for (const tenant of tenants) {
    const days = policies[tenant].retentionDays ?? fallback;
    if (days < 1) continue;
    const store = await getIncidentStore(tenant);
    const incidents = await store.prune(days, tenant);
    const archives = await store.pruneTenantArchives(days, tenant);
    console.log(tenant, { incidents, archives });
  }
}
