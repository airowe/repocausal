import { describe, expect, it } from "vitest";
import { createProviderAvailabilityLoader, providerAvailabilitySamples } from "@/lib/metrics/provider-metrics";
import type { ProviderDescriptor } from "@/lib/execution/types";

const provider = (id: string, available: boolean): ProviderDescriptor => ({
  id, label: id, kind: "local", capabilities: ["run-command"], isolation: "process", available, unavailableReason: available ? null : "unavailable"
});

describe("provider availability metrics", () => {
  it("maps provider availability without leaking configuration details", () => {
    expect(providerAvailabilitySamples([
      provider("local", true),
      { ...provider("revyl", false), kind: "device-cloud", isolation: "managed-sandbox", unavailableReason: "secret-ish detail" }
    ])).toEqual([
      { provider: "local", isolation: "process", available: 1 },
      { provider: "revyl", isolation: "managed-sandbox", available: 0 }
    ]);
  });

  it("caches the expensive provider probe within the TTL and coalesces concurrent loads", async () => {
    let calls = 0;
    let now = 1_000;
    const loader = createProviderAvailabilityLoader(async () => {
      calls += 1;
      return [provider("local", true)];
    }, 30_000, () => now);
    const [first, second] = await Promise.all([loader.load(), loader.load()]);
    expect(first).toEqual([provider("local", true)]);
    expect(second).toEqual([provider("local", true)]);
    expect(calls).toBe(1);
    await loader.load();
    expect(calls).toBe(1);
    now += 29_999;
    await loader.load();
    expect(calls).toBe(1);
    now += 1;
    await loader.load();
    expect(calls).toBe(2);
  });

  it("clears the cache after a failed probe and supports explicit invalidation", async () => {
    let calls = 0;
    let fail = true;
    const loader = createProviderAvailabilityLoader(async () => {
      calls += 1;
      if (fail) throw new Error("probe failed");
      return [provider("local", true)];
    }, 60_000);
    await expect(loader.load()).rejects.toThrow("probe failed");
    fail = false;
    expect(await loader.load()).toEqual([provider("local", true)]);
    expect(calls).toBe(2);
    await loader.load();
    expect(calls).toBe(2);
    loader.clear();
    await loader.load();
    expect(calls).toBe(3);
  });

  it("disables caching when the TTL is zero", async () => {
    let calls = 0;
    const loader = createProviderAvailabilityLoader(async () => {
      calls += 1;
      return [provider("local", true)];
    }, 0);
    await loader.load();
    await loader.load();
    expect(calls).toBe(2);
  });
});
