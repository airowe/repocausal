import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { IncidentAnalysisSchema, type IncidentAnalysis } from "@/lib/contracts";
import { FileJobQueue } from "@/lib/jobs/durable-queue";
import { IncidentCommander } from "@/lib/commander/incident-commander";
import { createOfflineCommanderHandlers } from "@/lib/commander/offline-handlers";
import { FileAnalysisCache } from "@/lib/persistence/file-store";

const tempDirs: string[] = [];
const originalRoot = process.env.CAUSEHOUND_ROOT;
const originalAnalysisDir = process.env.CAUSEHOUND_HUSE_ANALYSIS_DIR;
const originalCacheDir = process.env.CAUSEHOUND_ANALYSIS_CACHE_DIR;

beforeEach(() => {
  delete process.env.CAUSEHOUND_ROOT;
  delete process.env.CAUSEHOUND_HUSE_ANALYSIS_DIR;
  delete process.env.CAUSEHOUND_ANALYSIS_CACHE_DIR;
});
afterEach(async () => {
  if (originalRoot === undefined) delete process.env.CAUSEHOUND_ROOT;
  else process.env.CAUSEHOUND_ROOT = originalRoot;
  if (originalAnalysisDir === undefined) delete process.env.CAUSEHOUND_HUSE_ANALYSIS_DIR;
  else process.env.CAUSEHOUND_HUSE_ANALYSIS_DIR = originalAnalysisDir;
  if (originalCacheDir === undefined) delete process.env.CAUSEHOUND_ANALYSIS_CACHE_DIR;
  else process.env.CAUSEHOUND_ANALYSIS_CACHE_DIR = originalCacheDir;
  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

async function demoAnalysis(incidentId?: string): Promise<IncidentAnalysis> {
  const analysis = IncidentAnalysisSchema.parse(JSON.parse(await fs.readFile("data/demo/RC-02.json", "utf8")));
  return incidentId ? { ...analysis, id: incidentId } : analysis;
}

async function runUntil(commander: IncidentCommander, terminal: string): Promise<string> {
  let outcome = "";
  for (let step = 0; step < 8 && outcome !== terminal; step += 1) outcome = (await commander.runOnce({ workerId: "agent" })).outcome;
  return outcome;
}

describe("offline incident commander", () => {
  it("runs real local stages and stops at human approval", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "causehound-commander-agent-"));
    tempDirs.push(root);
    const queue = new FileJobQueue(root);
    const commander = new IncidentCommander(queue, createOfflineCommanderHandlers({ analysisPath: "data/demo/RC-02.json" }));
    await commander.start({ tenant: "acme", incidentId: "incident-1" });
    expect(await runUntil(commander, "approval")).toBe("approval");
    expect((await commander.runOnce({ workerId: "agent" })).outcome).toBe("waiting");
    const approved = await commander.approve("incident-1", "admin@example.com", "acme");
    expect(approved).toBeTruthy();
    expect(await commander.approve("incident-1", "admin@example.com", "acme")).toEqual(approved);
    expect((await commander.runOnce({ workerId: "agent" })).outcome).toBe("completed");
  }, 15_000);

  it("loads a job-supplied analysis path without a worker default file", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "causehound-commander-job-path-"));
    tempDirs.push(root);
    const queue = new FileJobQueue(root);
    const commander = new IncidentCommander(queue, createOfflineCommanderHandlers());
    const analysisPath = path.resolve("data/demo/RC-02.json");
    await commander.start({ tenant: "acme", incidentId: "incident-2", data: { analysisPath } });
    expect(await runUntil(commander, "approval")).toBe("approval");
  }, 15_000);

  it("loads analysis from a directory named after the incident id", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "causehound-commander-dir-"));
    tempDirs.push(root);
    await fs.writeFile(path.join(root, "incident-3.json"), `${JSON.stringify(await demoAnalysis("incident-3"), null, 2)}\n`);
    const queue = new FileJobQueue(path.join(root, "jobs"));
    const commander = new IncidentCommander(queue, createOfflineCommanderHandlers({ analysisPath: root }));
    await commander.start({ tenant: "acme", incidentId: "incident-3" });
    expect(await runUntil(commander, "approval")).toBe("approval");
  }, 15_000);

  it("loads analysis from CAUSEHOUND_HUSE_ANALYSIS_DIR under CAUSEHOUND_ROOT", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "causehound-commander-env-dir-"));
    tempDirs.push(root);
    const analysisDir = path.join(root, "analyses");
    await fs.mkdir(analysisDir, { recursive: true });
    await fs.writeFile(path.join(analysisDir, "incident-4.json"), `${JSON.stringify(await demoAnalysis("incident-4"), null, 2)}\n`);
    process.env.CAUSEHOUND_ROOT = root;
    process.env.CAUSEHOUND_HUSE_ANALYSIS_DIR = analysisDir;
    const commander = new IncidentCommander(new FileJobQueue(path.join(root, "jobs")), createOfflineCommanderHandlers());
    await commander.start({ tenant: "acme", incidentId: "incident-4" });
    expect(await runUntil(commander, "approval")).toBe("approval");
  }, 15_000);

  it("loads a tenant-owned cached analysis whose id matches the incident", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "causehound-commander-cache-"));
    tempDirs.push(root);
    const cacheDir = path.join(root, "cache");
    process.env.CAUSEHOUND_ANALYSIS_CACHE_DIR = cacheDir;
    const analysis = await demoAnalysis("incident-5");
    await new FileAnalysisCache(cacheDir).set({
      cacheKey: "a".repeat(64),
      createdAt: new Date().toISOString(),
      tenant: "acme",
      model: "fixture",
      promptVersion: "1",
      schemaVersion: "1",
      responseHash: "b".repeat(64),
      latencyMs: 1,
      usage: { inputTokens: 1, outputTokens: 1, reasoningTokens: 0, cachedTokens: 0 },
      incident: analysis
    });
    const commander = new IncidentCommander(new FileJobQueue(path.join(root, "jobs")), createOfflineCommanderHandlers());
    await commander.start({ tenant: "acme", incidentId: "incident-5" });
    expect(await runUntil(commander, "approval")).toBe("approval");
  }, 15_000);

  it("fails the job when no analysis source is available", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "causehound-commander-missing-"));
    tempDirs.push(root);
    process.env.CAUSEHOUND_ANALYSIS_CACHE_DIR = path.join(root, "cache");
    const commander = new IncidentCommander(new FileJobQueue(path.join(root, "jobs")), createOfflineCommanderHandlers());
    await commander.start({ tenant: "acme", incidentId: "incident-6" });
    expect(await runUntil(commander, "failed")).toBe("failed");
  }, 15_000);

  it("ignores a cached analysis that belongs to another tenant", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "causehound-commander-cache-tenant-"));
    tempDirs.push(root);
    const cacheDir = path.join(root, "cache");
    process.env.CAUSEHOUND_ANALYSIS_CACHE_DIR = cacheDir;
    await new FileAnalysisCache(cacheDir).set({
      cacheKey: "c".repeat(64),
      createdAt: new Date().toISOString(),
      tenant: "other",
      model: "fixture",
      promptVersion: "1",
      schemaVersion: "1",
      responseHash: "d".repeat(64),
      latencyMs: 1,
      usage: { inputTokens: 1, outputTokens: 1, reasoningTokens: 0, cachedTokens: 0 },
      incident: await demoAnalysis("incident-7")
    });
    const commander = new IncidentCommander(new FileJobQueue(path.join(root, "jobs")), createOfflineCommanderHandlers());
    await commander.start({ tenant: "acme", incidentId: "incident-7" });
    expect(await runUntil(commander, "failed")).toBe("failed");
  }, 15_000);
});
