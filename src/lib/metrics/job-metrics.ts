import type { JobQueueSummary, JobRecord } from "@/lib/jobs/durable-queue";

export function oldestJobAgeSeconds(jobs: Array<Pick<JobRecord, "tenant" | "status" | "createdAt">>, now = Date.now()): Record<string, number> {
  const ages: Record<string, number> = {};
  for (const job of jobs) {
    if (!["queued", "running"].includes(job.status)) continue;
    const age = Math.max(0, Math.floor((now - Date.parse(job.createdAt)) / 1000));
    ages[job.tenant] = Math.max(ages[job.tenant] ?? 0, age);
  }
  return ages;
}

export function approvalWaitMetrics(jobs: JobRecord[], now = Date.now()): { counts: Record<string, number>; oldestSeconds: Record<string, number> } {
  const counts: Record<string, number> = {};
  const oldestSeconds: Record<string, number> = {};
  for (const job of jobs) {
    const payload = job.payload && typeof job.payload === "object" ? job.payload as { stage?: string } : {};
    if (payload.stage !== "awaiting-approval" || job.status === "dead") continue;
    counts[job.tenant] = (counts[job.tenant] ?? 0) + 1;
    const age = Math.max(0, Math.floor((now - Date.parse(job.createdAt)) / 1000));
    oldestSeconds[job.tenant] = Math.max(oldestSeconds[job.tenant] ?? 0, age);
  }
  return { counts, oldestSeconds };
}

export function jobMetricsFromSummary(summary: JobQueueSummary, now = Date.now()): {
  oldestJobAge: Record<string, number>;
  approvalCounts: Record<string, number>;
  approvalOldestSeconds: Record<string, number>;
} {
  const ageSeconds = (value: string) => Math.max(0, Math.floor((now - Date.parse(value)) / 1000));
  const oldestJobAge = Object.fromEntries(Object.entries(summary.oldestActiveByTenant).map(([tenant, at]) => [tenant, ageSeconds(at)]));
  const approvalCounts = Object.fromEntries(Object.entries(summary.approvalsByTenant).map(([tenant, item]) => [tenant, item.count]));
  const approvalOldestSeconds = Object.fromEntries(Object.entries(summary.approvalsByTenant).map(([tenant, item]) => [tenant, ageSeconds(item.oldestAt)]));
  return { oldestJobAge, approvalCounts, approvalOldestSeconds };
}
