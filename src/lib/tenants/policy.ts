import { promises as fs } from "node:fs";
import path from "node:path";
import { z } from "zod";
import { NotificationPolicySchema } from "@/lib/notifications/policy";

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

export async function loadTenantPolicies(root = process.cwd()): Promise<Record<string, TenantPolicy>> {
  try { return PoliciesSchema.parse(JSON.parse(await fs.readFile(path.join(root, "data", "tenant-policies.json"), "utf8"))); }
  catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return {}; throw error; }
}

export async function getTenantPolicy(tenant: string, root = process.cwd()): Promise<TenantPolicy> {
  return (await loadTenantPolicies(root))[tenant] ?? {};
}

export async function saveTenantPolicy(tenant: string, value: unknown, actor: string, root = process.cwd()): Promise<TenantPolicy> {
  if (!tenant.trim()) throw new Error("Tenant is required");
  const policies = await loadTenantPolicies(root);
  const policy = TenantPolicySchema.parse({ ...TenantPolicySchema.parse(value), updatedAt: new Date().toISOString(), updatedBy: actor });
  policies[tenant] = policy;
  const target = path.join(root, "data", "tenant-policies.json");
  await fs.mkdir(path.dirname(target), { recursive: true });
  const temp = `${target}.${process.pid}.tmp`;
  await fs.writeFile(temp, `${JSON.stringify(policies, null, 2)}\n`, { mode: 0o600 });
  await fs.rename(temp, target);
  return policy;
}

export async function deleteTenantPolicy(tenant: string, root = process.cwd()): Promise<boolean> {
  const policies = await loadTenantPolicies(root);
  if (!Object.hasOwn(policies, tenant)) return false;
  delete policies[tenant];
  const target = path.join(root, "data", "tenant-policies.json");
  await fs.mkdir(path.dirname(target), { recursive: true });
  const temp = `${target}.${process.pid}.${Date.now()}.tmp`;
  await fs.writeFile(temp, `${JSON.stringify(policies, null, 2)}\n`, { mode: 0o600 });
  await fs.rename(temp, target);
  return true;
}
