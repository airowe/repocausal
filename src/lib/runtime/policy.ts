import type { ProviderDescriptor } from "@/lib/execution/types";

export function isAirGapped(): boolean {
  return process.env.REPOCAUSAL_AIR_GAPPED === "1";
}

export function airGappedProviderError(provider: ProviderDescriptor): string | null {
  if (!isAirGapped()) return null;
  if (provider.kind === "ci" || provider.kind === "device-cloud" || provider.kind === "mobile-build" || provider.isolation === "managed-sandbox") {
    return `${provider.label} requires an external service and is disabled in air-gapped mode.`;
  }
  return null;
}
