import type { ProviderDescriptor } from "@/lib/execution/types";
import { runtimeConfig, runtimeEnvironment, type RuntimeEnvironment } from "./config";

export function isAirGapped(env: RuntimeEnvironment = runtimeEnvironment()): boolean {
  return runtimeConfig(env).airGapped;
}

export function airGappedProviderError(provider: ProviderDescriptor): string | null {
  if (!isAirGapped()) return null;
  if (provider.kind === "ci" || provider.kind === "device-cloud" || provider.kind === "mobile-build" || provider.isolation === "managed-sandbox") {
    return `${provider.label} requires an external service and is disabled in air-gapped mode.`;
  }
  return null;
}
