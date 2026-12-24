import { describe, expect, it } from "vitest";
import { loadBenchmarkReport, loadDemoDataset } from "@/lib/demo/load-demo-data";

describe("demo dataset cache", () => {
  it("reuses the in-process dataset until the data cache is disabled", async () => {
    const first = await loadDemoDataset();
    const started = Date.now();
    const second = await loadDemoDataset();
    expect(second).toBe(first);
    expect(Date.now() - started).toBeLessThan(80);
    expect(await loadBenchmarkReport()).toEqual(first.benchmarkReport);
  });
});
