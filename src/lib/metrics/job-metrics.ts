import type { JobRecord } from "@/lib/jobs/durable-queue";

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
