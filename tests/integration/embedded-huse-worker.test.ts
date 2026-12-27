import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { startEmbeddedHuseWorker } from "@/lib/commander/embedded-worker";
import { FileJobQueue } from "@/lib/jobs/durable-queue";
import { IncidentCommander } from "@/lib/commander/incident-commander";
import { setQueueControl } from "@/lib/jobs/control";

const tempDirs: string[] = [];
const envKeys = [
  "VITEST",
  "NEXT_RUNTIME",
  "NEXT_PHASE",
  "CAUSEHOUND_ROOT",
  "CAUSEHOUND_JOB_DIR",
  "CAUSEHOUND_JOB_CONTROL_FILE",
  "CAUSEHOUND_HUSE_ANALYSIS_DIR",
  "CAUSEHOUND_HUSE_WORKER",
  "CAUSEHOUND_POSTGRES_URL",
  "CAUSEHOUND_ANALYSIS_CACHE_DIR"
] as const;
const originalEnv = Object.fromEntries(envKeys.map((key) => [key, process.env[key]]));
const globalWorker = globalThis as typeof globalThis & { __causehoundHuseWorker?: boolean };

beforeEach(() => {
  delete process.env.CAUSEHOUND_POSTGRES_URL;
  delete process.env.CAUSEHOUND_HUSE_WORKER;
  delete process.env.NEXT_PHASE;
});

afterEach(async () => {
  process.emit("SIGTERM");
  process.emit("SIGINT");
  await new Promise((resolve) => setTimeout(resolve, 50));
  globalWorker.__causehoundHuseWorker = false;
  for (const key of envKeys) {
    const value = originalEnv[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

async function prepareRoot(): Promise<{ root: string; queue: FileJobQueue; commander: IncidentCommander }> {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "causehound-embedded-worker-"));
  tempDirs.push(root);
  const jobDir = path.join(root, "jobs");
  const analysisDir = path.join(root, "analyses");
  await fs.mkdir(jobDir, { recursive: true });
  await fs.mkdir(analysisDir, { recursive: true });
  await fs.copyFile("data/demo/RC-02.json", path.join(analysisDir, "incident-worker.json"));
  await fs.copyFile("data/demo/RC-02.json", path.join(analysisDir, "incident-paused.json"));
  process.env.CAUSEHOUND_ROOT = root;
  process.env.CAUSEHOUND_JOB_DIR = jobDir;
  process.env.CAUSEHOUND_JOB_CONTROL_FILE = path.join(jobDir, "control.json");
  process.env.CAUSEHOUND_HUSE_ANALYSIS_DIR = analysisDir;
  process.env.CAUSEHOUND_ANALYSIS_CACHE_DIR = path.join(root, "cache");
  const queue = new FileJobQueue(jobDir);
  return { root, queue, commander: new IncidentCommander(queue, {}) };
}

function enableWorkerStart(): void {
  delete process.env.VITEST;
  process.env.NEXT_RUNTIME = "nodejs";
}

async function waitFor(predicate: () => Promise<boolean>, timeoutMs = 12_000): Promise<void> {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if (await predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error("timed out waiting for the embedded Huse worker");
}

async function stageOf(queue: FileJobQueue, tenant: string, incidentId: string, stage: string): Promise<boolean> {
  const jobs = await queue.listByIncident({ tenant, incidentId });
  return jobs.some((job) => (job.payload as { stage?: string }).stage === stage);
}

describe("embedded Huse worker", () => {
  it("does not start during tests", () => {
    startEmbeddedHuseWorker();
    expect(globalWorker.__causehoundHuseWorker).toBeUndefined();
  });

  it("claims queued jobs, skips paused tenants, and retries after a control-file error", async () => {
    const { queue, commander } = await prepareRoot();
    await setQueueControl({ paused: true, reason: "hold" }, "test", "paused");
    await commander.start({ tenant: "paused", incidentId: "incident-paused" });
    await setQueueControl({ paused: true, reason: "global hold" }, "test");
    enableWorkerStart();
    startEmbeddedHuseWorker();
    startEmbeddedHuseWorker();
    expect(globalWorker.__causehoundHuseWorker).toBe(true);

    await commander.start({ tenant: "acme", incidentId: "incident-worker" });
    await new Promise((resolve) => setTimeout(resolve, 1_200));
    expect(await stageOf(queue, "acme", "incident-worker", "awaiting-approval")).toBe(false);

    await setQueueControl({ paused: false, reason: null }, "test");
    await waitFor(() => stageOf(queue, "acme", "incident-worker", "awaiting-approval"));
    expect(await stageOf(queue, "paused", "incident-paused", "received")).toBe(true);

    await setQueueControl({ paused: false, reason: null }, "test", "paused");
    await waitFor(() => stageOf(queue, "paused", "incident-paused", "awaiting-approval"));

    process.emit("SIGTERM");
    await new Promise((resolve) => setTimeout(resolve, 1_200));
    globalWorker.__causehoundHuseWorker = false;

    await fs.writeFile(process.env.CAUSEHOUND_JOB_CONTROL_FILE!, "{not-json", { mode: 0o600 });
    enableWorkerStart();
    startEmbeddedHuseWorker();
    await new Promise((resolve) => setTimeout(resolve, 1_200));
    process.emit("SIGINT");
    await new Promise((resolve) => setTimeout(resolve, 50));
  }, 20_000);
});
