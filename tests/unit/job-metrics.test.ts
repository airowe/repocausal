import { describe, expect, it } from "vitest";
import { oldestJobAgeSeconds } from "@/lib/metrics/job-metrics";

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
});
