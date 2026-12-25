import { afterEach, describe, expect, it } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { IncidentInbox } from "@/lib/intake/store";
import { normalizeIncident } from "@/lib/intake/normalize";
import { ArtifactQuarantine } from "@/lib/mobile/artifact-quarantine";
import { CausalMemory } from "@/lib/memory/causal-memory";
import { OperatorMemory } from "@/lib/memory/operator-memory";
import { EvidenceLedger } from "@/lib/audit/evidence-ledger";
import { FileJobQueue } from "@/lib/jobs/durable-queue";
import { getQueueControl, setQueueControl } from "@/lib/jobs/control";
import { loadTeamMap, saveTeamMap } from "@/lib/auth/team-map";
import { getTenantPolicy, saveTenantPolicy } from "@/lib/tenants/policy";
import { deleteTenantData, exportTenantData } from "@/lib/tenants/data-lifecycle";
import { IncidentAnalysisSchema } from "@/lib/contracts";
import { FileAnalysisCache } from "@/lib/persistence/file-store";

const tempDirs: string[] = [];
afterEach(async () => { await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true }))); });

describe("tenant data lifecycle", () => {
  it("exports and deletes attributable stores while reporting retained audit state", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "causehound-lifecycle-"));
    tempDirs.push(root);
    const inbox = new IncidentInbox(path.join(root, "inbox"));
    const quarantine = new ArtifactQuarantine(path.join(root, "quarantine"));
    const memory = new CausalMemory(path.join(root, "memory.json"));
    const operatorMemory = new OperatorMemory(path.join(root, "operator-memory.json"));
    const ledger = new EvidenceLedger(path.join(root, "ledger.jsonl"));
    const queue = new FileJobQueue(path.join(root, "jobs"));
    const controlFile = path.join(root, "jobs", "control.json");
    const cache = new FileAnalysisCache(path.join(root, "cache"));
    const cacheRecord = (cacheKey: string, tenant: string) => ({
      cacheKey, tenant, createdAt: new Date().toISOString(), model: "m", promptVersion: "p", schemaVersion: "s", responseHash: "r", latencyMs: 1,
      usage: { inputTokens: 1, outputTokens: 1, reasoningTokens: 0, cachedTokens: 0 }, modelAnalysis: null as never, incident: null
    });
    await cache.set(cacheRecord("a".repeat(64), "acme"));
    await cache.set(cacheRecord("b".repeat(64), "other"));

    await inbox.ingest(normalizeIncident("generic", { id: "acme", title: "Acme incident" }), {}, "acme");
    await inbox.ingest(normalizeIncident("generic", { id: "other", title: "Other incident" }), {}, "other");
    await quarantine.ingest({ content: "same artifact", filename: "acme.log", source: "test", labels: { tenant: "acme" } });
    await quarantine.ingest({ content: "same artifact", filename: "other.log", source: "test", labels: { tenant: "other" } });
    const analysis = IncidentAnalysisSchema.parse(JSON.parse(await fs.readFile("data/demo/RC-02.json", "utf8")));
    await memory.remember(analysis, "acme");
    await memory.remember({ ...analysis, caseId: "other-case" }, "other");
    await ledger.append({ kind: "review", actor: "admin", tenant: "acme", subject: "incident", payload: { decision: "accept" } });
    await ledger.append({ kind: "review", actor: "admin", tenant: "other", subject: "incident", payload: { decision: "reject" } });
    await queue.enqueue({ type: "huse", tenant: "acme", payload: { incidentId: "acme" } });
    await queue.enqueue({ type: "huse", tenant: "other", payload: { incidentId: "other" } });
    await setQueueControl({ paused: true, reason: "acme maintenance" }, "admin", "acme", controlFile);
    await setQueueControl({ paused: true, reason: "other maintenance" }, "admin", "other", controlFile);
    await saveTeamMap({ "acme-admins": { role: "admin", tenant: "acme" }, "other-viewers": { role: "viewer", tenant: "other" } }, root);
    await saveTenantPolicy("acme", { retentionDays: 30 }, "admin", root);
    await saveTenantPolicy("other", { retentionDays: 60 }, "admin", root);

    await operatorMemory.rememberPractice({
      repositoryName: "acme", repositoryHash: "a".repeat(64), packageManager: "pnpm", testRunner: "vitest",
      lint: [], format: { indent: "2 spaces", quotes: "single", semicolons: true, trailingComma: true, sources: [] },
      conventions: ["pnpm"], digest: "b".repeat(64)
    }, "acme");
    const bundle = await exportTenantData("acme", { root, store: inbox, queue, quarantine, memory, operatorMemory, ledger, controlFile, cache });
    expect(bundle.stores.incidents).toMatchObject({ status: "exported", records: 1 });
    expect(bundle.stores.artifacts).toMatchObject({ status: "exported", records: 1 });
    expect(bundle.stores.causalMemory).toMatchObject({ status: "exported", records: 1 });
    expect(bundle.stores.operatorMemory).toMatchObject({ status: "exported", records: 1 });
    expect(bundle.stores.evidenceLedger).toMatchObject({ status: "exported", records: 1 });
    expect(bundle.stores.teamMap).toMatchObject({ status: "exported", records: 1 });
    expect(bundle.stores.jobs).toMatchObject({ status: "exported", records: 1 });
    expect(bundle.stores.analysisCache).toMatchObject({ status: "exported", records: 1 });

    const report = await deleteTenantData("acme", "admin@example.com", { root, store: inbox, queue, quarantine, memory, operatorMemory, ledger, controlFile, cache });
    expect(report.stores.incidents).toMatchObject({ status: "deleted", records: 1 });
    expect(report.stores.artifacts).toMatchObject({ status: "deleted", records: 1 });
    expect(report.stores.causalMemory).toMatchObject({ status: "deleted", records: 1 });
    expect(report.stores.operatorMemory).toMatchObject({ status: "deleted", records: 1 });
    expect((await operatorMemory.list("acme")).practices).toHaveLength(0);
    expect(report.stores.jobs).toMatchObject({ status: "deleted", records: 1 });
    expect(report.stores.analysisCache).toMatchObject({ status: "deleted", records: 1 });
    expect(report.stores.evidenceLedger).toMatchObject({ status: "retained", records: 1 });

    expect(await inbox.exportTenant("acme")).toHaveLength(0);
    expect(await inbox.exportTenant("other")).toHaveLength(1);
    expect(await quarantine.list({ labels: { tenant: "acme" } })).toHaveLength(0);
    expect(await quarantine.list({ labels: { tenant: "other" } })).toHaveLength(1);
    expect(await memory.list("acme")).toHaveLength(0);
    expect(await memory.list("other")).toHaveLength(1);
    expect((await loadTeamMap(root))["acme-admins"]).toBeUndefined();
    expect((await loadTeamMap(root))["other-viewers"]).toBeDefined();
    expect(await getTenantPolicy("acme", root)).toEqual({});
    expect((await getTenantPolicy("other", root)).retentionDays).toBe(60);
    expect(await queue.exportTenant("acme")).toHaveLength(0);
    expect(await queue.exportTenant("other")).toHaveLength(1);
    expect((await cache.list()).map((record) => record.tenant)).toEqual(["other"]);
    expect((await getQueueControl("acme", controlFile)).paused).toBe(false);
    expect((await getQueueControl("other", controlFile)).paused).toBe(true);
  });
});
