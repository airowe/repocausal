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
