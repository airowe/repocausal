import type { ProviderDescriptor } from "@/lib/execution/types";

export function providerAvailabilitySamples(providers: ProviderDescriptor[]): Array<{ provider: string; isolation: string; available: number }> {
  return providers.map((provider) => ({ provider: provider.id, isolation: provider.isolation, available: provider.available ? 1 : 0 }));
}
