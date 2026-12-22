import { execFile, spawn, type ChildProcess } from "node:child_process";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { getSqlClient, closePostgresPool } from "@/lib/db/postgres";
import { runWorkerLoop } from "@/lib/jobs/worker-loop";
import { oldestJobAgeSeconds } from "@/lib/metrics/job-metrics";
import type { DurableJobQueue, JobRecord, WorkerOptions } from "@/lib/jobs/durable-queue";
import { createWebhookPayload } from "./load-harness";

const execute = promisify(execFile);
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

type LeasableQueue = DurableJobQueue & {
  claim(options?: WorkerOptions): Promise<JobRecord | null>;
  fail(id: string, workerId: string, error: string): Promise<JobRecord | null>;
  succeed(id: string, workerId: string, result?: unknown): Promise<JobRecord | null>;
};

export interface QueueSaturationOptions {
  queue: DurableJobQueue;
  jobs: number;
  concurrency: number;
  handlerMs?: number;
  tenant?: string;
  snapshotLimit?: number;
  workerId?: string;
}

export interface QueueSaturationResult {
  jobs: number;
  concurrency: number;
  handlerMs: number;
  tenant: string;
  enqueueMs: number;
  drainMs: number;
  jobsPerSecond: number;
  processed: number;
  failed: number;
  completed: number;
  duplicates: number;
  snapshotLimit: number;
  snapshotMaxJobs: number;
  snapshotBounded: boolean;
  queueAgeSecondsAtStart: number;
  oldestJobAgeSecondsObserved: number;
  memoryMb: { startMb: number; peakMb: number; endMb: number };
}

export async function runQueueSaturation(options: QueueSaturationOptions): Promise<QueueSaturationResult> {
  const tenant = options.tenant ?? "chaos";
  const jobsCount = Math.max(1, Math.floor(options.jobs));
  const concurrency = Math.max(1, Math.floor(options.concurrency));
  const handlerMs = Math.max(0, options.handlerMs ?? 5);
  const snapshotLimit = Math.max(1, Math.min(500, options.snapshotLimit ?? 100));
  const workerId = options.workerId ?? `chaos-worker-${process.pid}`;
  const memory = () => Math.round((process.memoryUsage().rss / (1024 * 1024)) * 10) / 10;
  const startMb = memory();
  let peakMb = startMb;

  const enqueuedAt = new Map<string, number>();
  const processedIds = new Set<string>();
  const executions = new Map<string, number>();
  let processed = 0;
  let failed = 0;
  let snapshotMaxJobs = 0;
  let oldestObservedSeconds = 0;

  const enqueueStart = Date.now();
  for (let index = 0; index < jobsCount; index += 1) {
    const job = await options.queue.enqueue({ type: "chaos", tenant, payload: { index }, priority: index % 5 });
    enqueuedAt.set(job.id, Date.parse(job.createdAt));
  }
  const enqueueMs = Date.now() - enqueueStart;
  const queueAgeSecondsAtStart = oldestJobAgeSeconds(await options.queue.list())[tenant] ?? 0;

  let polling = true;
  const poll = (async () => {
    while (polling) {
      const snapshot = await options.queue.snapshot({ tenant, limit: snapshotLimit });
      snapshotMaxJobs = Math.max(snapshotMaxJobs, snapshot.jobs.length);
      const pending = [...enqueuedAt.entries()].filter(([id]) => !processedIds.has(id));
      if (pending.length > 0) {
        const oldest = Math.min(...pending.map(([, at]) => at));
        oldestObservedSeconds = Math.max(oldestObservedSeconds, Math.max(0, Math.floor((Date.now() - oldest) / 1000)));
      }
      const currentMb = memory();
      if (currentMb > peakMb) peakMb = currentMb;
      await sleep(25);
    }
  })();

  const started = Date.now();
  try {
    await runWorkerLoop({
      runOnce: async () => {
        const outcome = await options.queue.runOnce(async (job) => {
          if (handlerMs > 0) await sleep(handlerMs);
          executions.set(job.id, (executions.get(job.id) ?? 0) + 1);
          processedIds.add(job.id);
          return { index: (job.payload as { index?: number } | null)?.index ?? -1 };
        }, { workerId, leaseMs: 60_000, tenant });
        if (outcome.outcome === "succeeded") processed += 1;
        else if (outcome.outcome === "failed") failed += 1;
        return outcome;
      },
      outcome: (outcome) => outcome.outcome === "empty" ? "empty" : "processed",
      maxJobs: jobsCount + concurrency,
      concurrency,
      pollMs: 5,
      drainTimeoutMs: 30_000,
      isStopped: () => processed + failed >= jobsCount
    });
  } finally {
    polling = false;
    await poll;
  }
  const drainMs = Math.max(1, Date.now() - started);
  const completed = (await options.queue.list()).filter((job) => job.tenant === tenant && job.status === "succeeded").length;
  const duplicates = [...executions.values()].filter((count) => count > 1).length;
  const endMb = memory();
  if (endMb > peakMb) peakMb = endMb;
  return {
    jobs: jobsCount,
    concurrency,
    handlerMs,
    tenant,
    enqueueMs,
    drainMs,
    jobsPerSecond: Math.round((jobsCount / (drainMs / 1_000)) * 100) / 100,
    processed,
    failed,
    completed,
    duplicates,
    snapshotLimit,
    snapshotMaxJobs,
    snapshotBounded: snapshotMaxJobs <= snapshotLimit,
    queueAgeSecondsAtStart,
    oldestJobAgeSecondsObserved: oldestObservedSeconds,
    memoryMb: { startMb, peakMb, endMb }
  };
}

export interface WorkerKillOptions {
  queue: DurableJobQueue;
  backend: "file" | "postgres";
  target: string;
  tenant?: string;
  leaseMs?: number;
  cwd?: string;
}

export interface WorkerKillResult {
  backend: "file" | "postgres";
  jobId: string;
  leaseMs: number;
  victimWorkerId: string;
  victimExitCode: number | null;
  victimSignal: NodeJS.Signals | null;
  claimBlockedBeforeExpiry: boolean;
  leaseWaitMs: number;
  recoveryWorkerId: string;
  attemptsAfterReclaim: number;
  recovered: boolean;
  finalStatus: string;
}

const WORKER_SCRIPT = `
import { FileJobQueue } from "@/lib/jobs/durable-queue";
import { PostgresJobQueue } from "@/lib/jobs/postgres-queue";
import { getSqlClient, closeAllPostgresPools } from "@/lib/db/postgres";

const [backend, target, tenant, leaseMs, workerId] = process.argv.slice(2);
async function main() {
  let queue;
  if (backend === "postgres") {
    const client = await getSqlClient(target);
    if (!client) throw new Error("PostgreSQL client unavailable");
    queue = new PostgresJobQueue(client);
    await queue.migrate();
  } else {
    queue = new FileJobQueue(target);
  }
  const claimable = queue;
  const job = await claimable.claim({ workerId, leaseMs: Number(leaseMs), tenant });
  if (!job) { console.log("EMPTY"); process.exit(2); }
  console.log("CLAIMED " + job.id);
  setInterval(() => {}, 1000);
  await new Promise(() => {});
}
main().catch(async (error) => {
  console.error(error instanceof Error ? error.message : String(error));
  await closeAllPostgresPools().catch(() => undefined);
  process.exit(1);
});
`;

async function waitForClaim(child: ChildProcess, timeoutMs: number): Promise<{ jobId: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error(`Timed out waiting for the victim worker to claim a job. stderr=${stderr.trim()}`));
    }, timeoutMs);
    const onData = (chunk: Buffer) => {
      stdout += chunk.toString("utf8");
      const match = /CLAIMED ([a-f0-9-]{36})/.exec(stdout);
      if (match) {
        cleanup();
        resolve({ jobId: match[1], stderr });
      } else if (stdout.includes("EMPTY")) {
        cleanup();
        reject(new Error("Victim worker found no claimable job"));
      }
    };
    const onError = (chunk: Buffer) => { stderr += chunk.toString("utf8"); };
    const onExit = (code: number | null) => {
      cleanup();
      reject(new Error(`Victim worker exited before claiming a job (code ${code}). stderr=${stderr.trim()}`));
    };
    function cleanup() {
      clearTimeout(timer);
      child.stdout?.off("data", onData);
      child.stderr?.off("data", onError);
      child.off("exit", onExit);
    }
    child.stdout?.on("data", onData);
    child.stderr?.on("data", onError);
    child.once("exit", onExit);
  });
}

function waitForExit(child: ChildProcess, timeoutMs: number): Promise<{ code: number | null; signal: NodeJS.Signals | null }> {
  return new Promise((resolve, reject) => {
    if (child.exitCode !== null || child.signalCode !== null) {
      resolve({ code: child.exitCode, signal: child.signalCode });
      return;
    }
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error("Timed out waiting for the victim worker to exit"));
    }, timeoutMs);
    child.once("exit", (code, signal) => {
      clearTimeout(timer);
      resolve({ code, signal });
    });
  });
}

export async function runWorkerKill(options: WorkerKillOptions): Promise<WorkerKillResult> {
  const queue = options.queue as LeasableQueue;
  const cwd = options.cwd ?? process.cwd();
  const tenant = options.tenant ?? "chaos";
  const leaseMs = Math.max(200, options.leaseMs ?? 1_000);
  const victimWorkerId = `chaos-victim-${process.pid}`;
  const recoveryWorkerId = `chaos-recovery-${process.pid}`;
  const job = await queue.enqueue({ type: "chaos", tenant, payload: { scenario: "worker-kill" }, maxAttempts: 2 });
  const scriptPath = path.join(os.tmpdir(), `causehound-chaos-worker-${process.pid}-${Date.now()}.ts`);
  await fs.writeFile(scriptPath, WORKER_SCRIPT, "utf8");
  let child: ChildProcess | null = null;
  try {
    child = spawn(process.execPath, [
      "--import",
      "tsx",
      scriptPath,
      options.backend,
      options.target,
      tenant,
      String(leaseMs),
      victimWorkerId
    ], { cwd, env: { ...process.env }, stdio: ["ignore", "pipe", "pipe"] });
    const claimed = await waitForClaim(child, 20_000);
    if (claimed.jobId !== job.id) throw new Error(`Victim worker claimed ${claimed.jobId} instead of ${job.id}`);
    child.kill("SIGKILL");
    const exit = await waitForExit(child, 10_000);
    const abandoned = await queue.get(job.id);
    if (!abandoned || abandoned.status !== "running" || abandoned.lockedBy !== victimWorkerId || !abandoned.leaseUntil) {
      throw new Error("Victim worker did not leave a leased running job behind");
    }
    const early = await queue.claim({ workerId: "chaos-early", leaseMs, tenant });
    const claimBlockedBeforeExpiry = early === null;
    if (early) await queue.fail(early.id, "chaos-early", "chaos test: unexpected early claim");
    const leaseWaitMs = Math.max(0, Date.parse(abandoned.leaseUntil) - Date.now()) + 100;
    await sleep(leaseWaitMs);
    const reclaimed = await queue.claim({ workerId: recoveryWorkerId, leaseMs, tenant });
    if (!reclaimed) throw new Error("Recovery worker could not claim the expired job");
    const attemptsAfterReclaim = reclaimed.attempts;
    const completed = await queue.succeed(reclaimed.id, recoveryWorkerId, { recovered: true });
    const finalStatus = (await queue.get(job.id))?.status ?? "missing";
    return {
      backend: options.backend,
      jobId: job.id,
      leaseMs,
      victimWorkerId,
      victimExitCode: exit.code,
      victimSignal: exit.signal,
      claimBlockedBeforeExpiry,
      leaseWaitMs,
      recoveryWorkerId,
      attemptsAfterReclaim,
      recovered: claimBlockedBeforeExpiry && attemptsAfterReclaim === 2 && completed?.status === "succeeded" && finalStatus === "succeeded",
      finalStatus
    };
  } finally {
    if (child && child.exitCode === null) child.kill("SIGKILL");
    await fs.rm(scriptPath, { force: true });
  }
}

export interface WebhookFloodOptions {
  baseUrl: string;
  webhookSecret: string;
  requests: number;
  concurrency?: number;
  tenant?: string;
  fetchImpl?: typeof fetch;
}

export interface WebhookFloodResult {
  requests: number;
  accepted: number;
  rateLimited: number;
  otherErrors: number;
  statuses: Record<string, number>;
  retryAfterValues: string[];
  elapsedMs: number;
  requestsPerSecond: number;
  healthAfter: number;
  pass: boolean;
}

export async function runWebhookFlood(options: WebhookFloodOptions): Promise<WebhookFloodResult> {
  const baseUrl = options.baseUrl.replace(/\/+$/, "");
  const fetchImpl = options.fetchImpl ?? fetch;
  const concurrency = Math.max(1, Math.floor(options.concurrency ?? 8));
  const runId = `flood-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const tenant = options.tenant ?? "flood";
  const statuses: Record<string, number> = {};
  const retryAfterValues: string[] = [];
  let accepted = 0;
  let rateLimited = 0;
  let otherErrors = 0;
  let next = 0;
  const started = Date.now();
  await Promise.all(Array.from({ length: concurrency }, async () => {
    while (true) {
      const index = next++;
      if (index >= options.requests) return;
      try {
        const response = await fetchImpl(`${baseUrl}/api/webhooks/incidents`, {
          method: "POST",
          headers: { "content-type": "application/json", authorization: `Bearer ${options.webhookSecret}` },
          body: JSON.stringify(createWebhookPayload(`${runId}-${tenant}`, index))
        });
        const key = String(response.status);
        statuses[key] = (statuses[key] ?? 0) + 1;
        if (response.status === 429) {
          rateLimited += 1;
          const retryAfter = response.headers.get("retry-after");
          if (retryAfter) retryAfterValues.push(retryAfter);
        } else if (response.status === 200 || response.status === 202) {
          accepted += 1;
        } else {
          otherErrors += 1;
        }
        await response.arrayBuffer();
      } catch {
        otherErrors += 1;
        statuses["network-error"] = (statuses["network-error"] ?? 0) + 1;
      }
    }
  }));
  const elapsedMs = Math.max(1, Date.now() - started);
  const healthAfter = await fetchImpl(`${baseUrl}/api/health`).then((response) => response.status).catch(() => 0);
  return {
    requests: options.requests,
    accepted,
    rateLimited,
    otherErrors,
    statuses,
    retryAfterValues,
    elapsedMs,
    requestsPerSecond: Math.round((options.requests / (elapsedMs / 1_000)) * 100) / 100,
    healthAfter,
    pass: rateLimited > 0 && otherErrors === 0 && healthAfter === 200
  };
}

export interface DatabaseInterruptOptions {
  baseUrl: string;
  postgresUrl: string;
  pgDataDir: string;
  webhookSecret: string;
  pgCtl?: string;
  pgStartOptions?: string;
  pgLogFile?: string;
  fetchImpl?: typeof fetch;
  stopDatabase?: () => Promise<void>;
  startDatabase?: () => Promise<void>;
  verifyPersistence?: (incidentId: string) => Promise<boolean>;
}

export interface DatabaseInterruptResult {
  baselineHealth: number;
  baselineReady: number;
  seededIncidentId: string;
  stopMs: number;
  healthDuringOutage: { status: number; latencyMs: number };
  readyDuringOutage: { status: number; latencyMs: number; checks: Array<{ name: string; status: string }>; leakedSecret: boolean };
  webhookDuringOutage: { status: number; latencyMs: number; leakedSecret: boolean; bodyPrefix: string };
  startMs: number;
  recoveryMs: number;
  readyAfter: number;
  webhookAfter: { status: number; latencyMs: number };
  persistedIncident: boolean;
  pass: boolean;
}

export async function runDatabaseInterrupt(options: DatabaseInterruptOptions): Promise<DatabaseInterruptResult> {
  const baseUrl = options.baseUrl.replace(/\/+$/, "");
  const fetchImpl = options.fetchImpl ?? fetch;
  const pgCtl = options.pgCtl ?? "pg_ctl";
  const port = new URL(options.postgresUrl).port || "5432";
  const password = (() => { try { return decodeURIComponent(new URL(options.postgresUrl).password); } catch { return ""; } })();
  const leaks = (text: string) => text.includes(options.postgresUrl) || (password.length >= 4 && text.includes(password)) || /postgres(?:ql)?:\/\//.test(text);
  const runId = `chaos-db-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

  const timed = async (url: string, init?: RequestInit) => {
    const started = performance.now();
    try {
      const response = await fetchImpl(url, init);
      const text = await response.text();
      return { status: response.status, latencyMs: Math.round((performance.now() - started) * 100) / 100, text };
    } catch (error) {
      return { status: 0, latencyMs: Math.round((performance.now() - started) * 100) / 100, text: error instanceof Error ? error.message : String(error) };
    }
  };
  const postWebhook = (sequence: number) => timed(`${baseUrl}/api/webhooks/incidents`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${options.webhookSecret}` },
    body: JSON.stringify(createWebhookPayload(runId, sequence))
  });

  const baselineHealth = (await timed(`${baseUrl}/api/health`)).status;
  const baselineReady = (await timed(`${baseUrl}/api/health/ready`)).status;
  const seed = await postWebhook(0);
  if (seed.status !== 200 && seed.status !== 202) throw new Error(`Could not seed an incident before the database interruption (HTTP ${seed.status})`);
  const seededIncidentId = (JSON.parse(seed.text) as { incidentId?: string }).incidentId ?? "";
  if (!seededIncidentId) throw new Error("Seed webhook did not return an incidentId");

  const stopStarted = performance.now();
  if (options.stopDatabase) await options.stopDatabase();
  else await execute(pgCtl, ["-D", options.pgDataDir, "stop", "-m", "immediate", "-w", "-t", "30"], { timeout: 60_000 });
  const stopMs = Math.round((performance.now() - stopStarted) * 100) / 100;

  const healthDuringOutage = await timed(`${baseUrl}/api/health`);
  const readyDuringOutage = await timed(`${baseUrl}/api/health/ready`);
  let checks: Array<{ name: string; status: string }> = [];
  try {
    checks = ((JSON.parse(readyDuringOutage.text) as { checks?: Array<{ name: string; status: string }> }).checks ?? [])
      .map((check) => ({ name: check.name, status: check.status }));
  } catch { /* record empty checks when the body is not JSON */ }
  const webhookDuringOutage = await postWebhook(1);

  const startStarted = performance.now();
  if (options.startDatabase) await options.startDatabase();
  else {
    const args = ["-D", options.pgDataDir, "start", "-o", options.pgStartOptions ?? `-p ${port} -h 127.0.0.1`, "-w", "-t", "30"];
    if (options.pgLogFile) args.push("-l", options.pgLogFile);
    await execute(pgCtl, args, { timeout: 60_000 });
  }
  const startMs = Math.round((performance.now() - startStarted) * 100) / 100;

  let readyAfter = 0;
  const recoveryStarted = Date.now();
  while (Date.now() - recoveryStarted < 60_000) {
    const probe = await timed(`${baseUrl}/api/health/ready`);
    if (probe.status === 200) { readyAfter = probe.status; break; }
    readyAfter = probe.status;
    await sleep(100);
  }
  const recoveryMs = Date.now() - recoveryStarted;
  const webhookAfter = await postWebhook(2);

  let persistedIncident = false;
  if (options.verifyPersistence) {
    persistedIncident = await options.verifyPersistence(seededIncidentId).catch(() => false);
  } else {
    try {
      const client = await getSqlClient(options.postgresUrl);
      if (client) {
        const rows = await client.query<{ title: string | null }>("SELECT document->>'title' AS title FROM causehound_incidents WHERE id=$1", [seededIncidentId]);
        persistedIncident = rows.rows.length === 1;
      }
    } finally {
      await closePostgresPool(options.postgresUrl).catch(() => undefined);
    }
  }

  const readyLeaked = leaks(readyDuringOutage.text);
  const webhookLeaked = leaks(webhookDuringOutage.text);
  return {
    baselineHealth,
    baselineReady,
    seededIncidentId,
    stopMs,
    healthDuringOutage: { status: healthDuringOutage.status, latencyMs: healthDuringOutage.latencyMs },
    readyDuringOutage: { status: readyDuringOutage.status, latencyMs: readyDuringOutage.latencyMs, checks, leakedSecret: readyLeaked },
    webhookDuringOutage: { status: webhookDuringOutage.status, latencyMs: webhookDuringOutage.latencyMs, leakedSecret: webhookLeaked, bodyPrefix: webhookDuringOutage.text.slice(0, 160) },
    startMs,
    recoveryMs,
    readyAfter,
    webhookAfter: { status: webhookAfter.status, latencyMs: webhookAfter.latencyMs },
    persistedIncident,
    pass: baselineHealth === 200
      && baselineReady === 200
      && healthDuringOutage.status === 200
      && readyDuringOutage.status === 503
      && !readyLeaked
      && webhookDuringOutage.status >= 400
      && !webhookLeaked
      && readyAfter === 200
      && (webhookAfter.status === 200 || webhookAfter.status === 202)
      && persistedIncident
  };
}
