import type { DurableJobQueue, JobRecord } from "./durable-queue";

export async function retryJob(queue: DurableJobQueue, id: string, actor: string, tenant: string): Promise<JobRecord | null> {
  const job = await queue.get(id);
  if (!job || job.tenant !== tenant || !["failed", "dead"].includes(job.status)) return null;
  const payload = job.payload && typeof job.payload === "object" ? job.payload as Record<string, unknown> : { value: job.payload };
  return queue.enqueue({
    type: job.type,
    tenant: job.tenant,
    maxAttempts: job.maxAttempts,
    priority: job.priority,
    payload: { ...payload, retriedFrom: job.id, retriedBy: actor, retriedAt: new Date().toISOString() }
  });
}
