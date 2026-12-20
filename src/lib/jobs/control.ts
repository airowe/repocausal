import { promises as fs } from "node:fs";
import path from "node:path";
import { z } from "zod";
import { PostgresCoordination } from "@/lib/persistence/postgres-coordination";

const ControlEntrySchema = z.object({
  paused: z.boolean(),
  reason: z.string().nullable(),
  actor: z.string().nullable(),
  updatedAt: z.string()
});
export type QueueControl = z.infer<typeof ControlEntrySchema>;
const FileSchema = z.object({
  version: z.literal(1),
  global: ControlEntrySchema.optional(),
  tenants: z.record(z.string(), ControlEntrySchema).default({})
});
const EMPTY: QueueControl = { paused: false, reason: null, actor: null, updatedAt: new Date(0).toISOString() };

export async function getQueueControl(tenant?: string, file?: string): Promise<QueueControl> {
  const postgres = await postgresControl(file);
  if (postgres) return await postgres.getQueueControl(controlScope(tenant)) ?? EMPTY;
  const stored = await load(targetFile(file));
  if (!stored) return EMPTY;
  if ("paused" in stored) return stored;
  if (tenant && stored.tenants[tenant]) return stored.tenants[tenant];
  return stored.global ?? EMPTY;
}

export async function setQueueControl(input: { paused: boolean; reason?: string | null }, actor: string, tenant?: string, file?: string): Promise<QueueControl> {
  const control: QueueControl = { paused: input.paused, reason: input.reason?.slice(0, 500) ?? null, actor, updatedAt: new Date().toISOString() };
  const postgres = await postgresControl(file);
  if (postgres) return postgres.setQueueControl(controlScope(tenant), input, actor);
  const target = targetFile(file);
  const release = await lock(target);
  try {
    const current = await load(target);
    const next = current && "paused" in current
      ? { version: 1 as const, global: current, tenants: tenant ? { [tenant]: control } : {} }
      : current ?? { version: 1 as const, tenants: {} };
    if (tenant) next.tenants[tenant] = control;
    else next.global = control;
    await fs.mkdir(path.dirname(target), { recursive: true, mode: 0o700 });
    const temp = `${target}.${process.pid}.${Date.now()}.tmp`;
    await fs.writeFile(temp, `${JSON.stringify(next, null, 2)}\n`, { mode: 0o600 });
    await fs.rename(temp, target);
    return control;
  } finally {
    await release();
  }
}

export async function deleteQueueControlTenant(tenant: string, file?: string): Promise<boolean> {
  const postgres = await postgresControl(file);
  if (postgres) return postgres.deleteQueueControl(controlScope(tenant));
  const target = targetFile(file);
  const release = await lock(target);
  try {
    const current = await load(target);
    if (!current || "paused" in current || !Object.hasOwn(current.tenants, tenant)) return false;
    delete current.tenants[tenant];
    const temp = `${target}.${process.pid}.${Date.now()}.tmp`;
    await fs.writeFile(temp, `${JSON.stringify(current, null, 2)}\n`, { mode: 0o600 });
    await fs.rename(temp, target);
    return true;
  } finally {
    await release();
  }
}

function targetFile(file?: string): string {
  return file ?? process.env.REPOCAUSAL_JOB_CONTROL_FILE ?? path.join(process.cwd(), ".repocausal", "jobs", "control.json");
}

function controlScope(tenant?: string): string {
  return tenant ?? "__global__";
}

async function postgresControl(file?: string): Promise<PostgresCoordination | null> {
  if (file || process.env.REPOCAUSAL_JOB_CONTROL_FILE || !process.env.REPOCAUSAL_POSTGRES_URL) return null;
  const coordination = await PostgresCoordination.fromEnvironment();
  if (coordination) await coordination.migrate(process.env.REPOCAUSAL_POSTGRES_URL);
  return coordination;
}

async function load(file: string): Promise<(z.infer<typeof FileSchema>) | (QueueControl & { paused: boolean }) | null> {
  try {
    const parsed = JSON.parse(await fs.readFile(/* turbopackIgnore: true */ file, "utf8")) as unknown;
    if (parsed && typeof parsed === "object" && "paused" in parsed) return ControlEntrySchema.parse(parsed);
    return FileSchema.parse(parsed);
  } catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return null; throw error; }
}

async function lock(file: string): Promise<() => Promise<void>> {
  const target = `${file}.lock`;
  await fs.mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
  for (let attempt = 0; attempt < 100; attempt += 1) {
    try {
      const handle = await fs.open(target, "wx", 0o600);
      return async () => { await handle.close(); await fs.unlink(target).catch(() => undefined); };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
  }
  throw new Error("Huse queue control is busy");
}
