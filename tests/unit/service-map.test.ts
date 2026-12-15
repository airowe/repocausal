import { describe, expect, it } from "vitest";
import { resolveRepositoryHint } from "@/lib/intake/service-map";

describe("service-to-repository mapping", () => {
  const mapping = { checkout: "apps/checkout", "checkout-api": "services/checkout-api", payments: "services/payments" };
  it("resolves exact services case-insensitively", () => {
    expect(resolveRepositoryHint("Checkout", mapping)).toBe("apps/checkout");
  });
  it("uses the longest matching service prefix", () => {
    expect(resolveRepositoryHint("checkout-api/worker", mapping)).toBe("services/checkout-api");
  });
  it("returns null for an unmapped service", () => {
    expect(resolveRepositoryHint("unknown", mapping)).toBeNull();
    expect(resolveRepositoryHint(null, mapping)).toBeNull();
  });
});
