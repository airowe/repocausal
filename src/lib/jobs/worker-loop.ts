export interface WorkerLoopInput<T> {
  runOnce: () => Promise<T>;
  outcome: (result: T) => "empty" | "processed";
  onResult?: (result: T) => void;
  maxJobs: number;
  concurrency: number;
  pollMs: number;
  isStopped: () => boolean;
  sleep?: (ms: number) => Promise<void>;
}

export async function runWorkerLoop<T>(input: WorkerLoopInput<T>): Promise<{ processed: number; emptyPolls: number }> {
  const concurrency = Math.max(1, Math.min(16, Math.floor(input.concurrency)));
  const sleep = input.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  let processed = 0;
  let emptyPolls = 0;
  const active = new Set<Promise<void>>();

  while (processed < input.maxJobs && !input.isStopped()) {
    while (active.size < concurrency && processed + active.size < input.maxJobs && !input.isStopped()) {
      const task = (async () => {
        const result = await input.runOnce();
        if (input.outcome(result) === "empty") emptyPolls += 1;
        else {
          processed += 1;
          input.onResult?.(result);
        }
      })();
      const tracked = task.finally(() => active.delete(tracked));
      active.add(tracked);
    }
    if (active.size > 0) {
      const before = processed;
      await Promise.race(active);
      if (processed === before && active.size === 0 && !input.isStopped()) await sleep(input.pollMs);
    } else if (!input.isStopped()) {
      await sleep(input.pollMs);
    }
  }
  await Promise.all(active);
  return { processed, emptyPolls };
}
