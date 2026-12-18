import { describe, expect, it } from "vitest";
import { runWorkerLoop } from "@/lib/jobs/worker-loop";

describe("parallel worker loop", () => {
  it("respects concurrency and the maximum processed count", async () => {
    let active = 0;
    let maxActive = 0;
    let created = 0;
    const runOnce = async () => {
      if (created >= 7) return { id: null };
      const id = ++created;
      active += 1;
      maxActive = Math.max(maxActive, active);
      await new Promise((resolve) => setTimeout(resolve, 2));
      active -= 1;
      return { id };
    };
    const result = await runWorkerLoop({ runOnce, outcome: (value) => value.id === null ? "empty" : "processed", maxJobs: 3, concurrency: 2, pollMs: 1, isStopped: () => false });
    expect(result.processed).toBe(3);
    expect(maxActive).toBe(2);
  });

  it("stops scheduling after an external stop signal", async () => {
    let stopped = false;
    let calls = 0;
    const result = await runWorkerLoop({
      runOnce: async () => { calls += 1; stopped = true; return "ok"; },
      outcome: () => "processed",
      maxJobs: 10,
      concurrency: 2,
      pollMs: 1,
      isStopped: () => stopped
    });
    expect(result.processed).toBe(1);
    expect(calls).toBeLessThanOrEqual(2);
  });

  it("returns after the drain timeout when an in-flight job is stuck", async () => {
    let stopped = false;
    setTimeout(() => { stopped = true; }, 5);
    const result = await runWorkerLoop({
      runOnce: async () => new Promise<never>(() => undefined),
      outcome: () => "processed",
      maxJobs: 10,
      concurrency: 1,
      pollMs: 1,
      drainTimeoutMs: 10,
      isStopped: () => stopped
    });
    expect(result.drained).toBe(false);
    expect(result.processed).toBe(0);
  });
});
