import { describe, expect, it } from "vitest";
import { tenantPauseSamples } from "@/lib/metrics/control-metrics";

describe("tenant pause metrics", () => {
  it("emits one deterministic gauge per tenant", () => {
    expect(tenantPauseSamples({ zeta: { paused: false }, acme: { paused: true } })).toEqual([
      { tenant: "acme", paused: 1 },
      { tenant: "zeta", paused: 0 }
    ]);
  });
});
