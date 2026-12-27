import { IncidentCommander } from "@/lib/commander/incident-commander";
import { shouldStartEmbeddedHuseWorker } from "@/lib/commander/huse-worker";
import { createOfflineCommanderHandlers } from "@/lib/commander/offline-handlers";
import { getQueueControl } from "@/lib/jobs/control";
import { getJobQueue } from "@/lib/jobs/queue-factory";
import { runWorkerLoop } from "@/lib/jobs/worker-loop";

const globalWorker = globalThis as typeof globalThis & { __causehoundHuseWorker?: boolean };

export function startEmbeddedHuseWorker(): void {
  if (!shouldStartEmbeddedHuseWorker() || globalWorker.__causehoundHuseWorker) return;
  globalWorker.__causehoundHuseWorker = true;
  void runEmbeddedHuseWorker().catch(() => {
    globalWorker.__causehoundHuseWorker = false;
  });
}

async function runEmbeddedHuseWorker(): Promise<void> {
  const workerId = `huse-embedded-${process.pid}`;
  let stopped = false;
  const stop = () => { stopped = true; };
  process.once("SIGTERM", stop);
  process.once("SIGINT", stop);
  while (!stopped) {
    try {
      const agent = new IncidentCommander(await getJobQueue(), createOfflineCommanderHandlers());
      await runWorkerLoop({
        runOnce: () => claimNext(agent, workerId),
        outcome: (result) => result.outcome === "empty" ? "empty" : "processed",
        maxJobs: 32,
        concurrency: 1,
        pollMs: 1_000,
        drainTimeoutMs: 5_000,
        isStopped: () => stopped,
        isPaused: async () => (await getQueueControl()).paused
      });
    } catch {
      if (!stopped) await new Promise((resolve) => setTimeout(resolve, 1_000));
    }
  }
}

async function claimNext(agent: IncidentCommander, workerId: string) {
  const queue = await getJobQueue();
  const tenants = Object.keys((await queue.summary()).countsByTenant).sort();
  for (const tenant of tenants) {
    if ((await getQueueControl(tenant)).paused) continue;
    const result = await agent.runOnce({ workerId, tenant });
    if (result.outcome !== "empty") return result;
  }
  return { job: null as never, outcome: "empty" as const };
}
