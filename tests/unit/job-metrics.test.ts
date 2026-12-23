import { describe, expect, it } from "vitest";
import { approvalWaitMetrics, jobMetricsFromSummary, oldestJobAgeSeconds } from "@/lib/metrics/job-metrics";

describe("job age metrics", () => {
  it("reports the oldest active job per tenant", () => {
    const now = Date.parse("2026-01-01T12:00:00Z");
    const ages = oldestJobAgeSeconds([
      { tenant: "acme", status: "queued", createdAt: "2026-01-01T11:00:00Z" },
      { tenant: "acme", status: "running", createdAt: "2026-01-01T10:00:00Z" },
      { tenant: "other", status: "queued", createdAt: "2026-01-01T11:30:00Z" },
      { tenant: "acme", status: "succeeded", createdAt: "2025-01-01T00:00:00Z" }
    ], now);
    expect(ages).toEqual({ acme: 7200, other: 1800 });
  });

  it("counts pending approvals and their oldest age per tenant", () => {
    const now = Date.parse("2026-01-01T12:00:00Z");
    const result = approvalWaitMetrics([
      { tenant: "acme", status: "succeeded", createdAt: "2026-01-01T11:00:00Z", payload: { stage: "awaiting-approval" } },
      { tenant: "acme", status: "queued", createdAt: "2026-01-01T10:00:00Z", payload: { stage: "awaiting-approval" } },
      { tenant: "acme", status: "dead", createdAt: "2026-01-01T09:00:00Z", payload: { stage: "awaiting-approval" } },
      { tenant: "other", status: "queued", createdAt: "2026-01-01T11:30:00Z", payload: { stage: "analyzing" } }
    ] as never, now);
    expect(result).toEqual({ counts: { acme: 2 }, oldestSeconds: { acme: 7200 } });
  });
  it("derives the same age and approval metrics from a bounded queue summary", () => {
    const now = Date.parse("2026-01-01T12:00:00Z");
    const result = jobMetricsFromSummary({
      countsByTenant: { acme: { queued: 2 } },
      oldestActiveByTenant: { acme: "2026-01-01T10:00:00Z" },
      approvalsByTenant: { acme: { count: 1, oldestAt: "2026-01-01T11:00:00Z" } }
    }, now);
    expect(result).toEqual({
      oldestJobAge: { acme: 7200 },
      approvalCounts: { acme: 1 },
      approvalOldestSeconds: { acme: 3600 }
    });
  });

});
