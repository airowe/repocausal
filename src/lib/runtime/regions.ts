import { runtimeConfig, runtimeEnv, runtimeEnvironment, type RuntimeEnvironment } from "./config";

export type RegionSettings = { region: string; postgresUrl: string | null; inboxDir: string | null; label: string | null };

export function resolveTenantRegion(tenant: string | undefined, override?: string, env: RuntimeEnvironment = runtimeEnvironment()): string {
  return regionFor(runtimeConfig(env), tenant, override);
}

export function regionSettings(tenant: string | undefined, override?: string, env: RuntimeEnvironment = runtimeEnvironment()): RegionSettings {
  const config = runtimeConfig(env);
  const region = regionFor(config, tenant, override);
  const regional = config.regions.regions[region] ?? {};
  const regionalUrl = regional.postgresUrlEnv ? runtimeEnv(regional.postgresUrlEnv, env)?.trim() : undefined;
  if (regional.postgresUrlEnv && !regionalUrl) {
    throw new Error(`Regional PostgreSQL URL ${regional.postgresUrlEnv} is not set`);
  }
  return {
    region,
    label: regional.label ?? null,
    postgresUrl: regionalUrl || config.postgresUrl || null,
    inboxDir: regional.inboxDir ?? config.inboxDir ?? null
  };
}

function regionFor(config: ReturnType<typeof runtimeConfig>, tenant: string | undefined, override?: string): string {
  const mapped = tenant ? config.tenantRegions[tenant] : undefined;
  return override || mapped || config.regions.defaultRegion;
}
