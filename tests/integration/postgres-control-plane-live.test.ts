import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Pool } from "pg";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { sha256 } from "@/lib/hash";
import { ArtifactQuarantine } from "@/lib/mobile/artifact-quarantine";
import { CausalMemory } from "@/lib/memory/causal-memory";
import { EvidenceLedger } from "@/lib/audit/evidence-ledger";
import { getAnalysisCache } from "@/lib/persistence/file-store";
import { getJobQueue } from "@/lib/jobs/queue-factory";
import { deleteQueueControlTenant, getQueueControl, setQueueControl } from "@/lib/jobs/control";
import { reserveRequest } from "@/lib/analysis/budget";
import { IncidentAnalysisSchema } from "@/lib/contracts";
import { closeAllPostgresPools } from "@/lib/db/postgres";

const connectionString = process.env.REPOCAUSAL_TEST_POSTGRES_URL;
const tenant = `live-control-${process.pid}-${Date.now()}`;
const managedVariables = [
  "REPOCAUSAL_POSTGRES_URL", "REPOCAUSAL_MAX_REQUESTS", "REPOCAUSAL_QUARANTINE_DIR", "REPOCAUSAL_ARTIFACT_BACKEND",
  "REPOCAUSAL_JOB_CONTROL_FILE", "REPOCAUSAL_ANALYSIS_CACHE_DIR", "REPOCAUSAL_MEMORY_FILE", "REPOCAUSAL_EVIDENCE_LEDGER"
] as const;
let previous: Record<string, string | undefined> = {};
let pool: Pool | null = null;
let root = "";

beforeEach(async () => {
  previous = Object.fromEntries(managedVariables.map((name) => [name, process.env[name]]));
  root = await fs.mkdtemp(path.join(os.tmpdir(), "repocausal-live-control-"));
  process.env.REPOCAUSAL_POSTGRES_URL = connectionString;
  process.env.REPOCAUSAL_MAX_REQUESTS = "1000";
  process.env.REPOCAUSAL_QUARANTINE_DIR = path.join(root, "quarantine");
  delete process.env.REPOCAUSAL_ARTIFACT_BACKEND;
  delete process.env.REPOCAUSAL_JOB_CONTROL_FILE;
  delete process.env.REPOCAUSAL_ANALYSIS_CACHE_DIR;
  delete process.env.REPOCAUSAL_MEMORY_FILE;
  delete process.env.REPOCAUSAL_EVIDENCE_LEDGER;
});

afterEach(async () => {
  if (pool) {
    await pool.query("DELETE FROM repocausal_artifacts WHERE tenant=$1", [tenant]).catch(() => undefined);
    await pool.query("DELETE FROM repocausal_jobs WHERE tenant=$1", [tenant]).catch(() => undefined);
    await pool.query("DELETE FROM repocausal_queue_control WHERE scope=$1", [tenant]).catch(() => undefined);
    await pool.query("DELETE FROM repocausal_causal_memory WHERE tenant=$1", [tenant]).catch(() => undefined);
    await pool.query("DELETE FROM repocausal_evidence_ledger WHERE tenant=$1", [tenant]).catch(() => undefined);
    await pool.query("DELETE FROM repocausal_analysis_cache WHERE cache_key=$1", [sha256(tenant)]).catch(() => undefined);
    await pool.query("DELETE FROM repocausal_request_budget").catch(() => undefined);
    await pool.end();
  }
  pool = null;
  await closeAllPostgresPools().catch(() => undefined);
  await fs.rm(root, { recursive: true, force: true });
  for (const name of managedVariables) { if (previous[name] === undefined) delete process.env[name]; else process.env[name] = previous[name]; }
});

describe.skipIf(!connectionString)("live PostgreSQL control plane", () => {
  it("shares artifacts, cache, memory, ledger, queue and control state", async () => {
    pool = new Pool({ connectionString });
    const quarantine = new ArtifactQuarantine();
    const artifact = await quarantine.ingest({ content: "shared-live-artifact", filename: "live.log", source: "live-test", labels: { tenant, kind: "logs" } });
    expect(await quarantine.get(artifact.id, tenant)).toMatchObject({ source: "live-test" });
    expect(await quarantine.list({ labels: { tenant } })).toHaveLength(1);

    const cache = await getAnalysisCache();
    const cacheKey = sha256(tenant);
    await cache.set({ cacheKey, createdAt: new Date().toISOString(), model: "test", promptVersion: "p", schemaVersion: "s", responseHash: "r", latencyMs: 1, usage: { inputTokens: 1, outputTokens: 1, reasoningTokens: 0, cachedTokens: 0 }, modelAnalysis: null as never, incident: null });
    expect((await cache.get(cacheKey))?.responseHash).toBe("r");

    const analysis = IncidentAnalysisSchema.parse(JSON.parse(await fs.readFile("data/demo/RC-02.json", "utf8")));
    const memory = new CausalMemory();
    await memory.remember(analysis, tenant);
    expect(await memory.list(tenant)).toHaveLength(1);

    const ledger = new EvidenceLedger();
    await ledger.append({ kind: "live", actor: "test", tenant, subject: "control-plane", payload: { ok: true } });
    expect((await ledger.verify()).valid).toBe(true);
    expect((await ledger.read()).some((entry) => entry.tenant === tenant)).toBe(true);

    await setQueueControl({ paused: true, reason: "live" }, "test", tenant);
    expect(await getQueueControl(tenant)).toMatchObject({ paused: true, reason: "live" });
    expect(await deleteQueueControlTenant(tenant)).toBe(true);

    const queue = await getJobQueue();
    await queue.enqueue({ type: "live", tenant, payload: { incidentId: tenant } });
    expect((await queue.snapshot({ tenant })).jobs).toHaveLength(1);
    expect(await queue.deleteTenant(tenant)).toBe(1);

    expect(await reserveRequest()).toBeGreaterThan(0);
  }, 60_000);
});
