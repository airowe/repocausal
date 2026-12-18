import type { TenantPolicy } from "./policy";

export function effectiveConcurrency(requested: number, policy: TenantPolicy): number {
  const safeRequested = Number.isFinite(requested) ? Math.floor(requested) : 1;
  return Math.max(1, Math.min(16, safeRequested, policy.maxConcurrentJobs ?? 16));
}
