import { loadTenantPolicies } from "../src/lib/tenants/policy";
import { getIncidentStore } from "../src/lib/intake/store-factory";

const policies = await loadTenantPolicies();
const fallback = Number(process.env.REPOCAUSAL_INBOX_RETENTION_DAYS ?? 0);
const tenants = Object.keys(policies);
if (tenants.length === 0 && fallback >= 1) {
  const store = await getIncidentStore();
  console.log("default", await store.prune(fallback));
} else {
  for (const tenant of tenants) {
    const days = policies[tenant].retentionDays ?? fallback;
    if (days < 1) continue;
    const store = await getIncidentStore(tenant);
    console.log(tenant, await store.prune(days, tenant));
  }
}
