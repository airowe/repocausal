import { readCheckoutFlags, type CheckoutFlags } from "../flags";
import { priceLegacyCart, priceModernCart, type ModernCart } from "./pricing";
import { resolveCheckoutStrategy } from "./strategy";

export function checkoutTotal(cart: ModernCart, flags: CheckoutFlags = readCheckoutFlags()): number {
  const strategy = resolveCheckoutStrategy(flags);
  if (strategy === "modern") return priceModernCart(cart);
  return priceLegacyCart(cart as never);
}
