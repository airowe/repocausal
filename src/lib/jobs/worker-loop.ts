export interface WorkerLoopInput<T> {
  runOnce: () => Promise<T>;
  outcome: (result: T) => "empty" | "processed";
  onResult?: (result: T) => void;
  maxJobs: number;
  concurrency: number;
  pollMs: number;
  drainTimeoutMs?: number;
  isStopped: () => boolean;
  isPaused?: () => boolean | Promise<boolean>;
  sleep?: (ms: number) => Promise<void>;
}

export async function runWorkerLoop<T>(input: WorkerLoopInput<T>): Promise<{ processed: number; emptyPolls: number; drained: boolean }> {
  const concurrency = Math.max(1, Math.min(16, Math.floor(input.concurrency)));
  const sleep = input.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  let processed = 0;
  let emptyPolls = 0;
  const active = new Set<Promise<void>>();

  while (processed < input.maxJobs && !input.isStopped()) {
    while (!(await input.isPaused?.()) && active.size < concurrency && processed + active.size < input.maxJobs && !input.isStopped()) {
      const task = (async () => {
        try {
          const result = await input.runOnce();
          if (input.outcome(result) === "empty") emptyPolls += 1;
          else {
            processed += 1;
            input.onResult?.(result);
          }
        } catch {
          emptyPolls += 1;
        }
      })();
      const tracked = task.finally(() => active.delete(tracked));
      active.add(tracked);
    }
    if (active.size > 0) {
      const before = processed;
      await raceWithTimeout(Promise.race(active), Math.min(100, input.pollMs));
      if (processed === before && active.size === 0 && !input.isStopped()) await sleep(input.pollMs);
    } else if (!input.isStopped()) {
      await sleep(input.pollMs);
    }
  }
  const drained = active.size === 0
    ? true
    : (await raceWithTimeout(Promise.all(active).then(() => true), input.drainTimeoutMs ?? 30_000)) ?? false;
  return { processed, emptyPolls, drained };
}

async function raceWithTimeout<T>(operation: Promise<T>, timeoutMs: number): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), timeoutMs);
  });
  try {
    return await Promise.race([operation, timeout]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}
