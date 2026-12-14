import { describe, expect, it } from "vitest";
import { checkoutTotal } from "../src/checkout/flow";

describe("checkout flag interaction", () => {
  it("keeps the modern checkout path when legacy pricing is also enabled", () => {
    const cart = { items: [{ sku: "book", amount: 1800 }] };
    expect(() => checkoutTotal(cart, { newCheckout: true, legacyPricing: true })).not.toThrow();
    expect(checkoutTotal(cart, { newCheckout: true, legacyPricing: true })).toBe(1800);
  });
});
