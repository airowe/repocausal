import type { DurableJobQueue, JobQueueSnapshot, JobRecord } from "./durable-queue";

export interface JobStreamSnapshot {
  sequence: number;
  at: string;
  counts: Record<string, number>;
  jobs: Array<{ id: string; type: string; status: JobRecord["status"]; attempts: number; tenant: string; updatedAt: string }>;
}

export function jobSnapshot(snapshot: JobQueueSnapshot): Omit<JobStreamSnapshot, "sequence"> {
  return {
    at: new Date().toISOString(),
    counts: Object.fromEntries(Object.entries(snapshot.counts).sort(([left], [right]) => left.localeCompare(right))),
    jobs: snapshot.jobs.map((job) => ({ id: job.id, type: job.type, status: job.status, attempts: job.attempts, tenant: job.tenant, updatedAt: job.updatedAt }))
  };
}

export function formatSseEvent(input: { event: string; data: unknown; id?: string }): string {
  return `${input.id ? `id: ${input.id}\n` : ""}event: ${input.event}\ndata: ${JSON.stringify(input.data)}\n\n`;
}

export async function* jobEventStream(input: {
  queue: Pick<DurableJobQueue, "snapshot">;
  tenant?: string;
  intervalMs?: number;
  maxIntervalMs?: number;
  heartbeatMs?: number;
  maxEvents?: number;
  signal?: AbortSignal;
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
}): AsyncGenerator<string> {
  const interval = input.intervalMs ?? 1_000;
  const maxInterval = Math.max(interval, input.maxIntervalMs ?? 5_000);
  const heartbeatMs = input.heartbeatMs ?? 15_000;
  const sleep = input.sleep ?? abortableSleep;
  const maxEvents = input.maxEvents ?? Number.POSITIVE_INFINITY;
  let previous = "";
  let sequence = 0;
  let emitted = 0;
  let delay = interval;
  let lastHeartbeat = Date.now();
  while (!input.signal?.aborted && emitted < maxEvents) {
    const snapshot = jobSnapshot(await input.queue.snapshot({ tenant: input.tenant, limit: 100 }));
    const digest = JSON.stringify({ counts: snapshot.counts, jobs: snapshot.jobs.map((job) => [job.id, job.status, job.attempts]) });
    if (digest !== previous) {
      previous = digest;
      sequence += 1;
      yield formatSseEvent({ event: "jobs", id: String(sequence), data: { ...snapshot, sequence } });
      emitted += 1;
      delay = interval;
    } else {
      const now = Date.now();
      if (now - lastHeartbeat >= heartbeatMs) {
        lastHeartbeat = now;
        yield formatSseEvent({ event: "heartbeat", data: { at: new Date(now).toISOString() } });
        emitted += 1;
      }
      delay = nextPollDelay(delay, false, interval, maxInterval);
    }
    if (emitted >= maxEvents) break;
    await sleep(delay, input.signal);
  }
}

export function nextPollDelay(current: number, changed: boolean, base: number, maximum: number): number {
  if (changed) return base;
  return Math.min(maximum, Math.max(base, current * 2));
}

function abortableSleep(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) return Promise.resolve();
  return new Promise((resolve) => {
    const timer = setTimeout(done, ms);
    function done() {
      clearTimeout(timer);
      signal?.removeEventListener("abort", done);
      resolve();
    }
    signal?.addEventListener("abort", done, { once: true });
  });
}
