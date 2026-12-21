import { describe, expect, it } from "vitest";
import { DEFAULT_PLAN_CACHE_DAYS, planFreshSince, planPruneBefore } from "../src/plan/lifetime";

describe("plan lifetime", () => {
  it("keeps a one-day prune grace after the freshness cutoff", () => {
    const now = new Date("2026-12-21T00:00:00.000Z");
    expect(planFreshSince({ PLAN_CACHE_DAYS: "10" }, now)).toBe("2026-12-11T00:00:00.000Z");
    expect(planPruneBefore({ PLAN_CACHE_DAYS: "10" }, now)).toBe("2026-12-10T00:00:00.000Z");
  });
  it("falls back to the default for invalid lengths", () => {
    const now = new Date("2026-12-21T00:00:00.000Z");
    expect(planFreshSince({ PLAN_CACHE_DAYS: "0" }, now)).toBe(new Date(now.getTime() - DEFAULT_PLAN_CACHE_DAYS * 86_400_000).toISOString());
    expect(planPruneBefore({ PLAN_CACHE_DAYS: "not-a-number" }, now)).toBe(new Date(now.getTime() - (DEFAULT_PLAN_CACHE_DAYS + 1) * 86_400_000).toISOString());
  });
});
