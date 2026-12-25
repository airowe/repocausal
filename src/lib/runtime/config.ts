import { z } from "zod";

export type RuntimeEnvironment = Record<string, string | undefined>;

export const RegionConfigSchema = z.object({
  label: z.string().optional(),
  postgresUrlEnv: z.string().optional(),
  inboxDir: z.string().optional()
});
export const RegionsConfigSchema = z.object({
  defaultRegion: z.string().default("default"),
  regions: z.record(z.string(), RegionConfigSchema).default({})
});
export type RegionsConfig = z.infer<typeof RegionsConfigSchema>;
const TenantRegionsSchema = z.record(z.string(), z.string().min(1));

export interface RuntimeConfig {
  regions: RegionsConfig;
  tenantRegions: Record<string, string>;
  postgresUrl: string | null;
  inboxDir: string | null;
  analysisCacheDir: string | null;
  airGapped: boolean;
  hostname: string;
  postgres: {
    poolSize: number;
    connectTimeoutMs: number;
    queryTimeoutMs: number;
  };
}

export function runtimeEnvironment(): RuntimeEnvironment {
  return process.env;
}

export function runtimeEnv(name: string, env: RuntimeEnvironment = runtimeEnvironment()): string | undefined {
  return env[name];
}

export function runtimeConfig(env: RuntimeEnvironment = runtimeEnvironment()): RuntimeConfig {
  return {
    regions: RegionsConfigSchema.parse(parseJson(env.CAUSEHOUND_REGIONS, {})),
    tenantRegions: TenantRegionsSchema.parse(parseJson(env.CAUSEHOUND_TENANT_REGIONS, {})),
    postgresUrl: nonEmpty(env.CAUSEHOUND_POSTGRES_URL),
    inboxDir: nonEmpty(env.CAUSEHOUND_INBOX_DIR),
    analysisCacheDir: nonEmpty(env.CAUSEHOUND_ANALYSIS_CACHE_DIR),
    airGapped: isEnabledFlag(env.CAUSEHOUND_AIR_GAPPED),
    hostname: nonEmpty(env.HOSTNAME) ?? "local",
    postgres: {
      poolSize: positiveSetting(env.CAUSEHOUND_POSTGRES_POOL_SIZE, 10),
      connectTimeoutMs: positiveSetting(env.CAUSEHOUND_POSTGRES_CONNECT_TIMEOUT_MS, 5_000),
      queryTimeoutMs: positiveSetting(env.CAUSEHOUND_POSTGRES_QUERY_TIMEOUT_MS, 10_000)
    }
  };
}

export function positiveSetting(value: string | undefined, fallback: number): number {
  const parsed = Number(value ?? fallback);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function parseJson(value: string | undefined, fallback: unknown): unknown {
  return value ? JSON.parse(value) as unknown : fallback;
}

function nonEmpty(value: string | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

export function isEnabledFlag(value: string | undefined): boolean {
  return ["1", "true", "yes", "on"].includes((value ?? "").trim().toLowerCase());
}
