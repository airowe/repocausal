import { Command } from "commander";
import { promises as fs } from "node:fs";
import path from "node:path";
import { LOAD_SCENARIOS, formatLoadReport, runLoadTest, type LoadScenario } from "../src/lib/performance/load-harness";

const program = new Command()
  .name("load-test")
  .description("Closed-loop HTTP load and soak test for a running Causehound server")
  .option("--url <url>", "server base URL", process.env.CAUSEHOUND_LOAD_URL ?? "http://127.0.0.1:3300")
  .option("--scenario <name>", `scenario (${LOAD_SCENARIOS.join(", ")})`, "mixed")
  .option("--concurrency <count>", "concurrent clients", "8")
  .option("--duration <seconds>", "measured duration in seconds", "30")
  .option("--warmup <seconds>", "warmup duration in seconds", "2")
  .option("--webhook-secret <secret>", "webhook credential", process.env.CAUSEHOUND_WEBHOOK_SECRET)
  .option("--metrics-token <token>", "metrics bearer token", process.env.CAUSEHOUND_METRICS_TOKEN)
  .option("--inbox-token <token>", "admin access token for inbox and SSE", process.env.CAUSEHOUND_INBOX_TOKEN)
  .option("--tenant <tenant>", "tenant label for generated payloads", "loadtest")
  .option("--server-pid <pid>", "sample RSS from this server process")
  .option("--label <label>", "label recorded in the report")
  .option("--max-error-rate <fraction>", "fail when the error rate exceeds this fraction", "0.01")
  .option("--p95-budget-ms <ms>", "fail when overall p95 latency exceeds this value")
  .option("--out <file>", "write the JSON report to this file")
  .option("--json", "print the JSON report")
  .parse();

const options = program.opts<{
  url: string;
  scenario: string;
  concurrency: string;
  duration: string;
  warmup: string;
  webhookSecret?: string;
  metricsToken?: string;
  inboxToken?: string;
  tenant: string;
  serverPid?: string;
  label?: string;
  maxErrorRate: string;
  p95BudgetMs?: string;
  out?: string;
  json?: boolean;
}>();

const scenario = options.scenario as LoadScenario;
if (!LOAD_SCENARIOS.includes(scenario)) {
  console.error(`Unknown scenario: ${options.scenario}. Expected one of: ${LOAD_SCENARIOS.join(", ")}`);
  process.exit(2);
}
const maxErrorRate = Number(options.maxErrorRate);
if (!Number.isFinite(maxErrorRate) || maxErrorRate < 0) {
  console.error("--max-error-rate must be a non-negative number");
  process.exit(2);
}
const p95Budget = options.p95BudgetMs === undefined ? null : Number(options.p95BudgetMs);
if (p95Budget !== null && (!Number.isFinite(p95Budget) || p95Budget <= 0)) {
  console.error("--p95-budget-ms must be a positive number");
  process.exit(2);
}

const report = await runLoadTest({
  baseUrl: options.url,
  scenario,
  concurrency: Number(options.concurrency),
  durationSeconds: Number(options.duration),
  warmupSeconds: Number(options.warmup),
  webhookSecret: options.webhookSecret,
  metricsToken: options.metricsToken,
  inboxToken: options.inboxToken,
  tenant: options.tenant,
  serverPid: options.serverPid ? Number(options.serverPid) : null,
  label: options.label
});

console.log(formatLoadReport(report));
if (options.out) {
  await fs.mkdir(path.dirname(path.resolve(options.out)), { recursive: true });
  await fs.writeFile(path.resolve(options.out), `${JSON.stringify(report, null, 2)}\n`, "utf8");
  console.log(`Wrote report to ${options.out}`);
}
if (options.json) console.log(JSON.stringify(report, null, 2));
if (report.errorRate > maxErrorRate) {
  console.error(`Error rate ${report.errorRate} exceeded the budget ${maxErrorRate}`);
  process.exitCode = 1;
}
if (p95Budget !== null && report.latency.p95Ms > p95Budget) {
  console.error(`p95 latency ${report.latency.p95Ms}ms exceeded the budget ${p95Budget}ms`);
  process.exitCode = 1;
}
