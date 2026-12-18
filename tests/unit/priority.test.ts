import { describe, expect, it } from "vitest";
import { scoreIncidentPriority } from "@/lib/intake/priority";
import type { StoredIncident } from "@/lib/intake/types";

const base = { severity: "high", occurrences: 4, stackTrace: "at a", triage: { likelyMobile: true, requiresHumanReview: true }, mergedInto: null, lastSeenAt: new Date().toISOString() } as Pick<StoredIncident, "severity" | "occurrences" | "stackTrace" | "triage" | "mergedInto" | "lastSeenAt">;

describe("incident priority", () => {
  it("combines severity, volume, evidence, mobile risk and recency", () => {
    const priority = scoreIncidentPriority(base);
    expect(priority.band).toBe("P0");
    expect(priority.score).toBeGreaterThanOrEqual(70);
    expect(priority.reasons.join(" ")).toContain("mobile signal");
  });
  it("demotes merged incidents and keeps low-volume informational signals at P3", () => {
    expect(scoreIncidentPriority({ ...base, mergedInto: "a".repeat(16) })).toMatchObject({ band: "P3", score: 0 });
    expect(scoreIncidentPriority({ ...base, severity: "info", occurrences: 1, stackTrace: null, triage: { ...base.triage, likelyMobile: false, requiresHumanReview: false }, lastSeenAt: new Date(Date.now() - 365 * 86_400_000).toISOString() }).band).toBe("P3");
  });
});
