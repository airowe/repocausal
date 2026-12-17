import { z } from "zod";

const RegionSchema = z.object({
  label: z.string().optional(),
  postgresUrlEnv: z.string().optional(),
  inboxDir: z.string().optional()
});
const RegionsSchema = z.object({
  defaultRegion: z.string().default("default"),
  regions: z.record(z.string(), RegionSchema).default({})
});
export type RegionSettings = { region: string; postgresUrl: string | null; inboxDir: string | null; label: string | null };

export function resolveTenantRegion(tenant: string | undefined, override?: string): string {
  const regions = RegionsSchema.parse(JSON.parse(process.env.REPOCAUSAL_REGIONS ?? "{}"));
  const mapping = JSON.parse(process.env.REPOCAUSAL_TENANT_REGIONS ?? "{}") as Record<string, unknown>;
  const mapped = tenant ? mapping[tenant] : undefined;
  const region = override || (typeof mapped === "string" && mapped ? mapped : regions.defaultRegion);
  return region;
}

export function regionSettings(tenant: string | undefined, override?: string): RegionSettings {
  const parsed = RegionsSchema.parse(JSON.parse(process.env.REPOCAUSAL_REGIONS ?? "{}"));
  const region = resolveTenantRegion(tenant, override);
  const config = parsed.regions[region] ?? {};
  return {
    region,
    label: config.label ?? null,
    postgresUrl: (config.postgresUrlEnv ? process.env[config.postgresUrlEnv] : undefined) ?? process.env.REPOCAUSAL_POSTGRES_URL ?? null,
    inboxDir: config.inboxDir ?? process.env.REPOCAUSAL_INBOX_DIR ?? null
  };
}
