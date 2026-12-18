import { describe, expect, it } from "vitest";
import { providerAvailabilitySamples } from "@/lib/metrics/provider-metrics";

describe("provider availability metrics", () => {
  it("maps provider availability without leaking configuration details", () => {
    expect(providerAvailabilitySamples([
      { id: "local", label: "Local", kind: "local", capabilities: ["run-command"], isolation: "process", available: true, unavailableReason: null },
      { id: "revyl", label: "Revyl", kind: "device-cloud", capabilities: ["physical-device"], isolation: "managed-sandbox", available: false, unavailableReason: "secret-ish detail" }
    ])).toEqual([
      { provider: "local", isolation: "process", available: 1 },
      { provider: "revyl", isolation: "managed-sandbox", available: 0 }
    ]);
  });
});
