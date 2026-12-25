import { ArtifactQuarantine } from "@/lib/mobile/artifact-quarantine";
import { CausalMemory } from "@/lib/memory/causal-memory";
import { OperatorMemory } from "@/lib/memory/operator-memory";
import { EvidenceLedger } from "@/lib/audit/evidence-ledger";
import { deleteTenantTeamMap, loadTeamMap, teamMapForTenant } from "@/lib/auth/team-map";
import { deleteTenantPolicy, getTenantPolicy } from "@/lib/tenants/policy";
import { deleteQueueControlTenant, getQueueControl } from "@/lib/jobs/control";
import { getIncidentStore } from "@/lib/intake/store-factory";
import type { IncidentStore } from "@/lib/intake/store";
import { getAnalysisCache, type AnalysisCache } from "@/lib/persistence/file-store";
import { getJobQueue } from "@/lib/jobs/queue-factory";
import type { DurableJobQueue } from "@/lib/jobs/durable-queue";

export type StoreOutcome =
  | { status: "exported" | "deleted"; records: number; data?: unknown; archivePath?: string | null }
  | { status: "retained" | "unsupported" | "failed"; records: number; detail: string };

export interface TenantDataBundle {
  schemaVersion: "causehound.tenant-export.v2";
  tenant: string;
  exportedAt: string;
  stores: Record<string, StoreOutcome>;
}

export interface TenantDeletionReport {
  schemaVersion: "causehound.tenant-deletion.v2";
  tenant: string;
  deletedAt: string;
  deleted: number;
  archivePath: string | null;
  stores: Record<string, StoreOutcome>;
}

export interface TenantDataOptions {
  root?: string;
  store?: IncidentStore;
  queue?: DurableJobQueue;
  quarantine?: ArtifactQuarantine;
  memory?: CausalMemory;
  operatorMemory?: OperatorMemory;
  ledger?: EvidenceLedger;
  controlFile?: string;
  cache?: AnalysisCache;
}

export async function exportTenantData(tenant: string, options: TenantDataOptions = {}): Promise<TenantDataBundle> {
  const root = options.root ?? process.cwd();
  const store = options.store ?? await getIncidentStore(tenant);
  const queue = options.queue ?? await getJobQueue();
  const quarantine = options.quarantine ?? new ArtifactQuarantine();
  const memory = options.memory ?? new CausalMemory();
  const operatorMemory = options.operatorMemory ?? new OperatorMemory();
  const ledger = options.ledger ?? new EvidenceLedger();
  const cache = options.cache ?? await getAnalysisCache();
  const [incidents, artifacts, memories, practices, ledgerEntries, teamMap, policy, jobs, queueControl, cachedAnalyses] = await Promise.all([
    store.exportTenant(tenant),
    quarantine.exportTenant(tenant),
    memory.list(tenant),
    operatorMemory.list(tenant),
    ledger.read().then((entries) => entries.filter((entry) => entry.tenant === tenant)),
    loadTeamMap(root).then((map) => teamMapForTenant(map, tenant)),
    getTenantPolicy(tenant, root),
    queue.exportTenant(tenant),
    getQueueControl(tenant, options.controlFile),
    cache.exportTenant(tenant)
  ]);
  return {
    schemaVersion: "causehound.tenant-export.v2",
    tenant,
    exportedAt: new Date().toISOString(),
    stores: {
      incidents: { status: "exported", records: incidents.length, data: incidents },
      artifacts: { status: "exported", records: artifacts.length, data: artifacts },
      causalMemory: { status: "exported", records: memories.length, data: memories },
      operatorMemory: { status: "exported", records: practices.practices.length + practices.codebases.length + practices.outcomes.length, data: practices },
      evidenceLedger: { status: "exported", records: ledgerEntries.length, data: ledgerEntries },
      teamMap: { status: "exported", records: Object.keys(teamMap).length, data: teamMap },
      tenantPolicy: { status: "exported", records: Object.keys(policy).length, data: policy },
      jobs: { status: "exported", records: jobs.length, data: jobs },
      queueControl: { status: "exported", records: 1, data: queueControl },
      sessionRevocations: { status: "retained", records: 0, detail: "Security state is retained until its signed session expiry." },
      rateLimits: { status: "retained", records: 0, detail: "Short-lived counters expire with their one-minute window." },
      webhookReplays: { status: "retained", records: 0, detail: "Delivery keys expire after the configured replay TTL." },
      samlRequests: { status: "retained", records: 0, detail: "SAML request and assertion IDs expire after their validation window." },
      analysisCache: { status: "exported", records: cachedAnalyses.length, data: cachedAnalyses }
    }
  };
}

export async function deleteTenantData(tenant: string, actor: string, options: TenantDataOptions = {}): Promise<TenantDeletionReport> {
  const root = options.root ?? process.cwd();
  const store = options.store ?? await getIncidentStore(tenant);
  const queue = options.queue ?? await getJobQueue();
  const quarantine = options.quarantine ?? new ArtifactQuarantine();
  const memory = options.memory ?? new CausalMemory();
  const operatorMemory = options.operatorMemory ?? new OperatorMemory();
  const ledger = options.ledger ?? new EvidenceLedger();
  const cache = options.cache ?? await getAnalysisCache();
  const stores: Record<string, StoreOutcome> = {};

  const incident = await attempt(async () => {
    const result = await store.deleteTenant(tenant, actor);
    return { status: "deleted" as const, records: result.deleted, archivePath: result.archivePath };
  });
  stores.incidents = incident.ok ? incident.value : { status: "failed", records: 0, detail: incident.error };

  const [artifactCount, memoryCount, operatorMemoryCount, teamMapCount, policyDeleted, jobCount, controlDeleted, ledgerCount, cacheCount] = await Promise.all([
    attempt(() => quarantine.deleteTenant(tenant)),
    attempt(() => memory.deleteTenant(tenant)),
    attempt(() => operatorMemory.deleteTenant(tenant)),
    attempt(() => deleteTenantTeamMap(tenant, root)),
    attempt(() => deleteTenantPolicy(tenant, root)),
    attempt(() => queue.deleteTenant(tenant)),
    attempt(() => deleteQueueControlTenant(tenant, options.controlFile)),
    attempt(() => ledger.read().then((entries) => entries.filter((entry) => entry.tenant === tenant).length)),
    attempt(() => cache.deleteTenant(tenant))
  ]);

  stores.artifacts = outcome(artifactCount, "deleted");
  stores.causalMemory = outcome(memoryCount, "deleted");
  stores.operatorMemory = outcome(operatorMemoryCount, "deleted");
  stores.teamMap = outcome(teamMapCount, "deleted");
  stores.tenantPolicy = policyDeleted.ok ? { status: "deleted", records: policyDeleted.value ? 1 : 0 } : { status: "failed", records: 0, detail: policyDeleted.error };
  stores.jobs = outcome(jobCount, "deleted");
  stores.queueControl = controlDeleted.ok ? { status: "deleted", records: controlDeleted.value ? 1 : 0 } : { status: "failed", records: 0, detail: controlDeleted.error };
  stores.evidenceLedger = ledgerCount.ok
    ? { status: "retained", records: ledgerCount.value, detail: "The hash-chained audit ledger is retained for tamper evidence and expires under the operator's audit-retention policy." }
    : { status: "failed", records: 0, detail: ledgerCount.error };
  stores.sessionRevocations = { status: "retained", records: 0, detail: "Security state is retained until its signed session expiry." };
  stores.rateLimits = { status: "retained", records: 0, detail: "Short-lived counters expire with their one-minute window." };
  stores.webhookReplays = { status: "retained", records: 0, detail: "Delivery keys expire after the configured replay TTL." };
  stores.samlRequests = { status: "retained", records: 0, detail: "SAML request and assertion IDs expire after their validation window." };
  stores.analysisCache = outcome(cacheCount, "deleted");

  const deleted = Object.values(stores).filter((item) => item.status === "deleted").reduce((sum, item) => sum + item.records, 0);
  return {
    schemaVersion: "causehound.tenant-deletion.v2",
    tenant,
    deletedAt: new Date().toISOString(),
    deleted,
    archivePath: incident.ok ? incident.value.archivePath : null,
    stores
  };
}

async function attempt<T>(operation: () => Promise<T>): Promise<{ ok: true; value: T } | { ok: false; error: string }> {
  try { return { ok: true, value: await operation() }; }
  catch (error) { return { ok: false, error: error instanceof Error ? error.message : "Store operation failed" }; }
}

function outcome<T extends number>(result: { ok: true; value: T } | { ok: false; error: string }, status: "deleted"): StoreOutcome {
  return result.ok ? { status, records: result.value } : { status: "failed", records: 0, detail: result.error };
}
