import type { DurableJobQueue, JobRecord } from "./durable-queue";

export interface JobStreamSnapshot {
  sequence: number;
  at: string;
  counts: Record<string, number>;
  jobs: Array<{ id: string; type: string; status: JobRecord["status"]; attempts: number; tenant: string; updatedAt: string }>;
}

export function jobSnapshot(jobs: JobRecord[], tenant?: string): Omit<JobStreamSnapshot, "sequence"> {
  const filtered = tenant ? jobs.filter((job) => job.tenant === tenant) : jobs;
  const counts: Record<string, number> = {};
  for (const job of filtered) counts[job.status] = (counts[job.status] ?? 0) + 1;
  return {
    at: new Date().toISOString(),
    counts,
    jobs: filtered.slice(0, 100).map((job) => ({ id: job.id, type: job.type, status: job.status, attempts: job.attempts, tenant: job.tenant, updatedAt: job.updatedAt }))
  };
}

export function formatSseEvent(input: { event: string; data: unknown; id?: string }): string {
  return `${input.id ? `id: ${input.id}\n` : ""}event: ${input.event}\ndata: ${JSON.stringify(input.data)}\n\n`;
}

export async function* jobEventStream(input: {
  queue: Pick<DurableJobQueue, "list">;
  tenant?: string;
  intervalMs?: number;
  heartbeatMs?: number;
  maxEvents?: number;
  signal?: AbortSignal;
}): AsyncGenerator<string> {
  const interval = input.intervalMs ?? 1_000;
  const heartbeatEvery = Math.max(1, Math.ceil((input.heartbeatMs ?? 15_000) / interval));
  const maxEvents = input.maxEvents ?? Number.POSITIVE_INFINITY;
  let previous = "";
  let ticks = 0;
  let sequence = 0;
  let emitted = 0;
  while (!input.signal?.aborted && emitted < maxEvents) {
    const snapshot = jobSnapshot(await input.queue.list(), input.tenant);
    const digest = JSON.stringify({ counts: snapshot.counts, jobs: snapshot.jobs.map((job) => [job.id, job.status, job.attempts]) });
    if (digest !== previous) {
      previous = digest;
      sequence += 1;
      yield formatSseEvent({ event: "jobs", id: String(sequence), data: { ...snapshot, sequence } });
      emitted += 1;
    } else if (ticks % heartbeatEvery === 0) {
      yield formatSseEvent({ event: "heartbeat", data: { at: new Date().toISOString() } });
    }
    ticks += 1;
    if (emitted >= maxEvents) break;
    await new Promise((resolve) => setTimeout(resolve, interval));
  }
}
