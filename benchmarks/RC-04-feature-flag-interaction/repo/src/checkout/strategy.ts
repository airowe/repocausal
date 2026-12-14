import type { CheckoutFlags } from "../flags";

export type CheckoutStrategy = "legacy" | "modern";

export function resolveCheckoutStrategy(flags: CheckoutFlags): CheckoutStrategy {
  if (flags.legacyPricing) return "legacy";
  if (flags.newCheckout) return "modern";
  return "legacy";
}
