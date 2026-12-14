export interface CheckoutFlags {
  newCheckout: boolean;
  legacyPricing: boolean;
}

export function readCheckoutFlags(env: NodeJS.ProcessEnv = process.env): CheckoutFlags {
  return {
    newCheckout: env.NEW_CHECKOUT === "true",
    legacyPricing: env.LEGACY_PRICING === "true"
  };
}
