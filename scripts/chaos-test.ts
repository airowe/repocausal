import { Command } from "commander";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { FileJobQueue, type DurableJobQueue } from "../src/lib/jobs/durable-queue";
import { PostgresJobQueue } from "../src/lib/jobs/postgres-queue";
import { closePostgresPool, getSqlClient } from "../src/lib/db/postgres";
import {
  runDatabaseInterrupt,
  runQueueSaturation,
  runWebhookFlood,
  runWorkerKill
} from "../src/lib/performance/chaos-harness";

const SCENARIOS = ["queue-saturation", "worker-kill", "webhook-flood", "db-interrupt", "all"] as const;
type ScenarioName = (typeof SCENARIOS)[number];

const program = new Command()
  .name("chaos-test")
  .description("Failure-injection scenarios for the incident store, Huse queue and webhook intake")
  .option("--scenario <name>", `scenario (${SCENARIOS.join(", ")})`, "all")
  .option("--backend <name>", "queue backend for queue scenarios: file or postgres", "file")
  .option("--postgres-url <url>", "PostgreSQL URL", process.env.CAUSEHOUND_TEST_POSTGRES_URL ?? process.env.CAUSEHOUND_POSTGRES_URL)
  .option("--base-url <url>", "running server URL", process.env.CAUSEHOUND_LOAD_URL ?? "http://127.0.0.1:3300")
  .option("--jobs <count>", "jobs for queue-saturation", "200")
  .option("--concurrency <count>", "workers for queue-saturation", "4")
  .option("--handler-ms <ms>", "simulated handler time for queue-saturation", "5")
  .option("--flood <count>", "webhook requests for webhook-flood", "140")
  .option("--webhook-secret <secret>", "webhook credential", process.env.CAUSEHOUND_WEBHOOK_SECRET)
  .option("--pg-data-dir <dir>", "PostgreSQL data directory for db-interrupt")
  .option("--pg-ctl <path>", "pg_ctl binary", "pg_ctl")
  .option("--pg-start-options <options>", "postgres options passed to pg_ctl -o")
  .option("--pg-log <file>", "pg_ctl -l log file")
  .option("--out <file>", "write the JSON results to this file")
  .option("--json", "print the JSON results")
  .parse();

const options = program.opts<{
  scenario: ScenarioName;
  backend: string;
  postgresUrl?: string;
  baseUrl: string;
  jobs: string;
  concurrency: string;
  handlerMs: string;
  flood: string;
  webhookSecret?: string;
  pgDataDir?: string;
  pgCtl: string;
  pgStartOptions?: string;
  pgLog?: string;
  out?: string;
  json?: boolean;
}>();

if (!SCENARIOS.includes(options.scenario)) {
  console.error(`Unknown scenario: ${options.scenario}. Expected one of: ${SCENARIOS.join(", ")}`);
  process.exit(2);
}
if (!["file", "postgres"].includes(options.backend)) {
  console.error("--backend must be file or postgres");
  process.exit(2);
}

const results: Record<string, unknown> = {};
let failed = false;

async function withQueue<T>(run: (queue: DurableJobQueue, target: string, tenant: string) => Promise<T>): Promise<T> {
  if (options.backend === "postgres") {
    if (!options.postgresUrl) throw new Error("--postgres-url is required for --backend postgres");
    const client = await getSqlClient(options.postgresUrl);
    if (!client) throw new Error("PostgreSQL client unavailable");
    const queue = new PostgresJobQueue(client);
    await queue.migrate();
    const tenant = `chaos-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    try {
      return await run(queue, options.postgresUrl, tenant);
    } finally {
      await queue.deleteTenant(tenant).catch(() => undefined);
      await closePostgresPool(options.postgresUrl).catch(() => undefined);
    }
  }
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "causehound-chaos-"));
  try {
    return await run(new FileJobQueue(root), root, "chaos");
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
}

async function queueSaturation(): Promise<void> {
  const result = await withQueue((queue, _target, tenant) => runQueueSaturation({
    queue,
    jobs: Number(options.jobs),
    concurrency: Number(options.concurrency),
    handlerMs: Number(options.handlerMs),
    tenant
  }));
  const pass = result.completed === result.jobs && result.duplicates === 0 && result.failed === 0 && result.snapshotBounded;
  results["queue-saturation"] = { pass, backend: options.backend, ...result };
  if (!pass) failed = true;
  console.log(`queue-saturation: ${pass ? "PASS" : "FAIL"} jobs=${result.jobs} concurrency=${result.concurrency} drainMs=${result.drainMs} jobsPerSecond=${result.jobsPerSecond} duplicates=${result.duplicates} snapshotMax=${result.snapshotMaxJobs}/${result.snapshotLimit}`);
}

async function workerKill(): Promise<void> {
  const result = await withQueue((queue, target, tenant) => runWorkerKill({
    queue,
    backend: options.backend as "file" | "postgres",
    target,
    tenant,
    leaseMs: 1_000
  }));
  results["worker-kill"] = { pass: result.recovered, ...result };
  if (!result.recovered) failed = true;
  console.log(`worker-kill: ${result.recovered ? "PASS" : "FAIL"} backend=${result.backend} victimSignal=${result.victimSignal} leaseWaitMs=${result.leaseWaitMs} attemptsAfterReclaim=${result.attemptsAfterReclaim} finalStatus=${result.finalStatus}`);
}

async function webhookFlood(): Promise<void> {
  if (!options.webhookSecret) throw new Error("--webhook-secret is required for webhook-flood");
  const result = await runWebhookFlood({
    baseUrl: options.baseUrl,
    webhookSecret: options.webhookSecret,
    requests: Number(options.flood)
  });
  results["webhook-flood"] = result;
  if (!result.pass) failed = true;
  console.log(`webhook-flood: ${result.pass ? "PASS" : "FAIL"} requests=${result.requests} accepted=${result.accepted} rateLimited=${result.rateLimited} otherErrors=${result.otherErrors} statuses=${JSON.stringify(result.statuses)} retryAfter=${result.retryAfterValues.join(",") || "none"} healthAfter=${result.healthAfter}`);
}

async function dbInterrupt(): Promise<void> {
  if (!options.postgresUrl) throw new Error("--postgres-url is required for db-interrupt");
  if (!options.pgDataDir) throw new Error("--pg-data-dir is required for db-interrupt");
  if (!options.webhookSecret) throw new Error("--webhook-secret is required for db-interrupt");
  const result = await runDatabaseInterrupt({
    baseUrl: options.baseUrl,
    postgresUrl: options.postgresUrl,
    pgDataDir: options.pgDataDir,
    webhookSecret: options.webhookSecret,
    pgCtl: options.pgCtl,
    pgStartOptions: options.pgStartOptions,
    pgLogFile: options.pgLog
  });
  results["db-interrupt"] = result;
  if (!result.pass) failed = true;
  console.log(`db-interrupt: ${result.pass ? "PASS" : "FAIL"} stopMs=${result.stopMs} readyDuringOutage=${result.readyDuringOutage.status} readyLatencyMs=${result.readyDuringOutage.latencyMs} webhookDuringOutage=${result.webhookDuringOutage.status} recoveryMs=${result.recoveryMs} readyAfter=${result.readyAfter} persisted=${result.persistedIncident}`);
}

const scenarios: string[] = options.scenario === "all"
  ? [
      "queue-saturation",
      "worker-kill",
      ...(options.webhookSecret ? ["webhook-flood"] : []),
      ...(options.pgDataDir && options.postgresUrl ? ["db-interrupt"] : [])
    ]
  : [options.scenario];

for (const name of scenarios) {
  if (name === "queue-saturation") await queueSaturation();
  else if (name === "worker-kill") await workerKill();
  else if (name === "webhook-flood") await webhookFlood();
  else if (name === "db-interrupt") await dbInterrupt();
}

if (options.out) {
  await fs.mkdir(path.dirname(path.resolve(options.out)), { recursive: true });
  await fs.writeFile(path.resolve(options.out), `${JSON.stringify(results, null, 2)}\n`, "utf8");
  console.log(`Wrote chaos results to ${options.out}`);
}
if (options.json) console.log(JSON.stringify(results, null, 2));
if (failed) process.exitCode = 1;
