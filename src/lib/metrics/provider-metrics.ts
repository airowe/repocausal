import { createDefaultGateway } from "@/lib/execution/adapters";
import type { ProviderDescriptor } from "@/lib/execution/types";
import { metricsSettings } from "@/lib/runtime/settings";

export function providerAvailabilitySamples(providers: ProviderDescriptor[]): Array<{ provider: string; isolation: string; available: number }> {
  return providers.map((provider) => ({ provider: provider.id, isolation: provider.isolation, available: provider.available ? 1 : 0 }));
}

export interface ProviderAvailabilityLoader {
  load(): Promise<ProviderDescriptor[]>;
  clear(): void;
}

// Probing every provider CLI costs seconds, so reporting surfaces share a short-lived snapshot.
export function createProviderAvailabilityLoader(
  loader: () => Promise<ProviderDescriptor[]> = () => createDefaultGateway().providers(),
  ttlMs = metricsSettings().providerAvailabilityTtlMs,
  now: () => number = Date.now
): ProviderAvailabilityLoader {
  let cached: { at: number; providers: Promise<ProviderDescriptor[]> } | null = null;
  return {
    async load() {
      const current = now();
      if (!cached || ttlMs <= 0 || current - cached.at >= ttlMs) {
        cached = { at: current, providers: loader() };
      }
      try {
        return await cached.providers;
      } catch (error) {
        cached = null;
        throw error;
      }
    },
    clear() {
      cached = null;
    }
  };
}

export const providerAvailability = createProviderAvailabilityLoader();
