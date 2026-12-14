import type { CheckoutFlags } from "../flags";

export function activeFlagNames(flags: CheckoutFlags): string[] {
  return Object.entries(flags).filter(([, enabled]) => enabled).map(([name]) => name);
}
