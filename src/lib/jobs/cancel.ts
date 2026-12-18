import type { DurableJobQueue, JobRecord } from "./durable-queue";

export async function cancelJob(queue: DurableJobQueue, id: string, actor: string, tenant: string): Promise<JobRecord | null> {
  const job = await queue.get(id);
  if (!job || job.tenant !== tenant || !["queued", "running"].includes(job.status)) return null;
  return queue.cancel(id, `cancelled by ${actor}`);
}
