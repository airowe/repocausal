import { promises as fs } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { NotificationPolicySchema } from "@/lib/notifications/policy";
import { PostgresCoordination } from "@/lib/persistence/postgres-coordination";
import { acquireFileLock } from "@/lib/persistence/file-lock";
import { storageSettings } from "@/lib/runtime/settings";

export const TenantPolicySchema = z.object({
  region: z.string().min(1).max(120).optional(),
  retentionDays: z.number().int().min(1).max(3650).optional(),
  notificationPolicy: NotificationPolicySchema.optional(),
  allowedProviders: z.array(z.string().min(1).max(120)).optional(),
  maxConcurrentJobs: z.number().int().min(1).max(64).optional(),
  webhookRateLimitPerMinute: z.number().int().min(1).max(100_000).optional(),
  updatedAt: z.string().optional(),
  updatedBy: z.string().optional()
});
export type TenantPolicy = z.infer<typeof TenantPolicySchema>;
const PoliciesSchema = z.record(z.string(), TenantPolicySchema);
const CONFIG_SCOPE = "tenant-policies";

export async function loadTenantPolicies(root = process.cwd()): Promise<Record<string, TenantPolicy>> {
  const postgres = await postgresPolicies(root);
  if (postgres) return PoliciesSchema.parse(await postgres.getConfiguration(CONFIG_SCOPE) ?? {});
  return loadFilePolicies(root);
}

export async function getTenantPolicy(tenant: string, root = process.cwd()): Promise<TenantPolicy> {
  return (await loadTenantPolicies(root))[tenant] ?? {};
}

export async function saveTenantPolicy(tenant: string, value: unknown, actor: string, root = process.cwd()): Promise<TenantPolicy> {
  if (!tenant.trim()) throw new Error("Tenant is required");
  const policy = TenantPolicySchema.parse({ ...TenantPolicySchema.parse(value), updatedAt: new Date().toISOString(), updatedBy: actor });
  await mutatePolicies(root, (policies) => ({ ...policies, [tenant]: policy }));
  return policy;
}

export async function deleteTenantPolicy(tenant: string, root = process.cwd()): Promise<boolean> {
  let removed = false;
  await mutatePolicies(root, (policies) => {
    if (!Object.hasOwn(policies, tenant)) return policies;
    removed = true;
    const next = { ...policies };
    delete next[tenant];
    return next;
  });
  return removed;
}

async function mutatePolicies(root: string, update: (policies: Record<string, TenantPolicy>) => Record<string, TenantPolicy>): Promise<Record<string, TenantPolicy>> {
  const postgres = await postgresPolicies(root);
  if (postgres) return PoliciesSchema.parse(await postgres.updateConfiguration(CONFIG_SCOPE, {}, (current) => update(PoliciesSchema.parse(current))));
  const target = policyFile(root);
  const release = await acquireFileLock(path.join(root, ".causehound", "tenant-policies.lock"));
  try {
    const next = update(await loadFilePolicies(root));
    await fs.mkdir(path.dirname(target), { recursive: true, mode: 0o700 });
    const temp = `${target}.${process.pid}.${randomUUID()}.tmp`;
    await fs.writeFile(temp, `${JSON.stringify(next, null, 2)}\n`, { mode: 0o600 });
    await fs.rename(temp, target);
    return next;
  } finally {
    await release();
  }
}

async function loadFilePolicies(root: string): Promise<Record<string, TenantPolicy>> {
  const writable = await readOptionalJson(policyFile(root));
  if (writable !== undefined) return PoliciesSchema.parse(writable);
  const shipped = await readOptionalJson(path.join(root, "data", "tenant-policies.json"));
  return shipped === undefined ? {} : PoliciesSchema.parse(shipped);
}

async function readOptionalJson(file: string): Promise<unknown | undefined> {
  try { return JSON.parse(await fs.readFile(/*turbopackIgnore: true*/ file, "utf8")); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
}

function policyFile(root: string): string {
  return path.join(root, ".causehound", "tenant-policies.json");
}

async function postgresPolicies(root: string): Promise<PostgresCoordination | null> {
  const { postgresUrl } = storageSettings();
  if (root !== process.cwd() || !postgresUrl) return null;
  const postgres = await PostgresCoordination.fromEnvironment();
  if (postgres) await postgres.migrate(postgresUrl);
  return postgres;
}
