import type { Command } from "commander";
import { IncidentCommander } from "../../src/lib/commander/incident-commander";
import { createOfflineCommanderHandlers } from "../../src/lib/commander/offline-handlers";
import { getJobQueue } from "../../src/lib/jobs/queue-factory";
import { runWorkerLoop } from "../../src/lib/jobs/worker-loop";
import { getQueueControl } from "../../src/lib/jobs/control";
import { effectiveConcurrency } from "../../src/lib/tenants/limits";
import { getTenantPolicy } from "../../src/lib/tenants/policy";

function registerHuseCommands(target: Command): void {
  target
    .command("run")
    .description("Start and advance a Huse investigation for an incident")
    .argument("<incidentId>", "incident identifier")
    .requiredOption("--analysis <file>", "incident analysis JSON")
    .option("--tenant <tenant>", "tenant", "default")
    .option("--steps <count>", "maximum stages to run", "8")
    .option("--json", "print one JSON object per stage")
    .action(async (incidentId: string, options: { analysis: string; tenant: string; steps: string; json?: boolean }) => {
      const maxSteps = Number(options.steps);
      if (!Number.isInteger(maxSteps) || maxSteps < 1 || maxSteps > 32) throw Error("--steps must be 1-32");
      const queue = await getJobQueue();
      const agent = new IncidentCommander(queue, createOfflineCommanderHandlers({ analysisPath: options.analysis }));
      const start = await agent.start({ tenant: options.tenant, incidentId });
      if (!options.json) console.log(`started ${start.id}`);
      for (let index = 0; index < maxSteps; index += 1) {
        const result = await agent.runOnce({ workerId: `huse-${process.pid}` });
        if (options.json) console.log(JSON.stringify({ stage: result.stage, outcome: result.outcome, nextJobId: result.nextJobId, reason: result.reason }));
        else console.log(`${result.outcome.padEnd(10)} ${result.stage ?? "-"}${result.nextJobId ? ` -> ${result.nextJobId}` : ""}${result.reason ? ` (${result.reason})` : ""}`);
        if (["approval", "waiting", "completed", "failed", "empty"].includes(result.outcome)) break;
      }
    });

  target
    .command("worker")
    .description("Run the durable Huse worker loop")
    .option("--analysis <file>", "optional incident analysis JSON or directory; jobs can also carry analysisPath")
    .option("--tenant <tenant>", "tenant", "default")
    .option("--max-jobs <count>", "maximum jobs to process", "20")
    .option("--poll-ms <ms>", "idle poll interval", "1000")
    .option("--concurrency <count>", "parallel workers", "1")
    .option("--drain-timeout-ms <ms>", "maximum shutdown drain time", "30000")
    .action(async (options: { analysis?: string; tenant: string; maxJobs: string; pollMs: string; concurrency: string; drainTimeoutMs: string }) => {
      const queue = await getJobQueue();
      const agent = new IncidentCommander(queue, createOfflineCommanderHandlers(options.analysis ? { analysisPath: options.analysis } : {}));
      const maxJobs = Number(options.maxJobs);
      const pollMs = Number(options.pollMs);
      const [control, tenantPolicy] = await Promise.all([getQueueControl(options.tenant), getTenantPolicy(options.tenant)]);
      const concurrency = effectiveConcurrency(Number(options.concurrency), tenantPolicy);
      if (concurrency !== Number(options.concurrency)) console.log(`Huse concurrency clamped to ${concurrency} by tenant policy.`);
      if (control.paused) console.log(`Huse queue is paused: ${control.reason ?? "no reason recorded"}`);
      let stopped = false;
      process.once("SIGINT", () => { stopped = true; });
      process.once("SIGTERM", () => { stopped = true; });
      const run = await runWorkerLoop({
        runOnce: () => agent.runOnce({ workerId: `huse-worker-${process.pid}`, tenant: options.tenant }),
        outcome: (result) => result.outcome === "empty" ? "empty" : "processed",
        onResult: (result) => console.log(`${result.outcome} ${result.stage ?? "-"}${result.nextJobId ? ` -> ${result.nextJobId}` : ""}`),
        maxJobs,
        concurrency,
        drainTimeoutMs: Number(options.drainTimeoutMs),
        pollMs,
        isStopped: () => stopped,
        isPaused: async () => (await getQueueControl(options.tenant)).paused
      });
      console.log(`Huse worker processed ${run.processed} job(s).`);
    });

  target
    .command("approve")
    .description("Approve a Huse job waiting at the publication gate")
    .argument("<incidentId>", "incident identifier")
    .option("--tenant <tenant>", "tenant", "default")
    .option("--actor <actor>", "approver identity", "operator")
    .option("--json", "print machine-readable output")
    .action(async (incidentId: string, options: { tenant: string; actor: string; json?: boolean }) => {
      const approved = await new IncidentCommander(await getJobQueue(), {}).approve(incidentId, options.actor, options.tenant);
      if (options.json) console.log(JSON.stringify(approved, null, 2));
      else console.log(approved ? `Approved ${incidentId}; publishing job ${approved.id}` : `No awaiting-approval job found for ${incidentId}`);
      if (!approved) process.exitCode = 1;
    });
}

export function registerAgentCommands(program: Command): void {
  registerHuseCommands(program);
  const huse = program.command("huse").alias("commander").description("Run Huse, the Causehound investigation agent");
  registerHuseCommands(huse);
}
