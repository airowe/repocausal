import { promises as fs } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { PostgresCoordination } from "@/lib/persistence/postgres-coordination";
import { acquireFileLock } from "@/lib/persistence/file-lock";
import { authSettings, storageSettings } from "@/lib/runtime/settings";
import { ROLES, type Role } from "./session";

export const TeamMapSchema = z.record(z.string(), z.object({
  role: z.enum(ROLES),
  tenant: z.string().min(1).optional()
}));
export type TeamMap = z.infer<typeof TeamMapSchema>;
const CONFIG_SCOPE = "team-map";

export function teamMapForTenant(map: TeamMap, tenant: string): TeamMap {
  return Object.fromEntries(Object.entries(map).filter(([, entry]) => entry.tenant === tenant));
}

export function replaceTenantTeamMap(existing: TeamMap, tenant: string, submitted: unknown): TeamMap {
  if (!tenant.trim()) throw new Error("Tenant is required");
  const scoped = TeamMapSchema.parse(submitted);
  for (const [group, entry] of Object.entries(scoped)) {
    if (entry.tenant !== tenant) throw new Error(`Group ${group} must target the current tenant`);
    const current = existing[group];
    if (current && current.tenant !== tenant) throw new Error(`Group ${group} is managed by another tenant`);
  }
  const preserved = Object.fromEntries(Object.entries(existing).filter(([, entry]) => entry.tenant !== tenant));
  return TeamMapSchema.parse({ ...preserved, ...scoped });
}

export async function loadTeamMap(root = process.cwd()): Promise<TeamMap> {
  const configured = storageSettings().teamMap;
  if (configured) return TeamMapSchema.parse(JSON.parse(configured));
  const postgres = await postgresTeamMap(root);
  if (postgres) return TeamMapSchema.parse(await postgres.getConfiguration(CONFIG_SCOPE) ?? {});
  return loadFileTeamMap(root);
}

export async function saveTeamMap(value: unknown, root = process.cwd()): Promise<TeamMap> {
  if (storageSettings().teamMap) throw new Error("Team map is managed by CAUSEHOUND_TEAM_MAP and cannot be edited here");
  const map = TeamMapSchema.parse(value);
  const postgres = await postgresTeamMap(root);
  if (postgres) return TeamMapSchema.parse(await postgres.updateConfiguration(CONFIG_SCOPE, {}, () => map));
  const release = await acquireFileLock(teamMapLockPath(root));
  try { await writeFileTeamMap(map, root); } finally { await release(); }
  return map;
}

export async function updateTenantTeamMap(tenant: string, submitted: unknown, root = process.cwd()): Promise<{ teamMap: TeamMap; previousEntries: number }> {
  if (storageSettings().teamMap) throw new Error("Team map is managed by CAUSEHOUND_TEAM_MAP and cannot be edited here");
  let previousEntries = 0;
  const map = await mutateTeamMap(root, (current) => {
    previousEntries = Object.keys(teamMapForTenant(current, tenant)).length;
    return replaceTenantTeamMap(current, tenant, submitted);
  });
  return { teamMap: teamMapForTenant(map, tenant), previousEntries };
}

export async function deleteTenantTeamMap(tenant: string, root = process.cwd()): Promise<number> {
  if (storageSettings().teamMap) throw new Error("Team map is managed by CAUSEHOUND_TEAM_MAP");
  let removed = 0;
  await mutateTeamMap(root, (current) => {
    removed = Object.keys(teamMapForTenant(current, tenant)).length;
    return replaceTenantTeamMap(current, tenant, {});
  });
  return removed;
}

export function applyTeamMap<T extends { role: Role; tenant: string; groups: string[] }>(
  identity: T,
  map: TeamMap,
  options: { allowCrossTenantAssignment?: boolean } = {}
): T {
  const matches = identity.groups.flatMap((group) => map[group] ? [{ group, ...map[group] }] : []);
  if (matches.length === 0) return identity;
  const rank = (role: Role) => ROLES.indexOf(role);
  const best = matches.sort((left, right) => rank(right.role) - rank(left.role))[0];
  const mappedTenant = best.tenant ?? identity.tenant;
  const defaultTenant = authSettings().tenant;
  const allowCrossTenant = options.allowCrossTenantAssignment ?? Boolean(storageSettings().teamMap);
  if (!allowCrossTenant && identity.tenant !== defaultTenant && identity.tenant !== mappedTenant) return identity;
  return { ...identity, role: best.role, tenant: mappedTenant };
}

async function mutateTeamMap(root: string, update: (current: TeamMap) => TeamMap): Promise<TeamMap> {
  const postgres = await postgresTeamMap(root);
  if (postgres) return TeamMapSchema.parse(await postgres.updateConfiguration(CONFIG_SCOPE, {}, (current) => update(TeamMapSchema.parse(current))));
  const release = await acquireFileLock(teamMapLockPath(root));
  try {
    const next = update(await loadFileTeamMap(root));
    await writeFileTeamMap(next, root);
    return next;
  } finally { await release(); }
}

async function loadFileTeamMap(root: string): Promise<TeamMap> {
  const writable = await readOptionalJson(teamMapFile(root));
  if (writable !== undefined) return TeamMapSchema.parse(writable);
  const shipped = await readOptionalJson(path.join(root, "data", "team-map.json"));
  return shipped === undefined ? {} : TeamMapSchema.parse(shipped);
}

async function readOptionalJson(file: string): Promise<unknown | undefined> {
  try { return JSON.parse(await fs.readFile(/*turbopackIgnore: true*/ file, "utf8")); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
}

async function writeFileTeamMap(map: TeamMap, root: string): Promise<void> {
  const target = teamMapFile(root);
  await fs.mkdir(path.dirname(target), { recursive: true, mode: 0o700 });
  const temp = `${target}.${process.pid}.${randomUUID()}.tmp`;
  await fs.writeFile(temp, `${JSON.stringify(map, null, 2)}\n`, { mode: 0o600 });
  await fs.rename(temp, target);
}

function teamMapFile(root: string): string {
  return path.join(root, ".causehound", "team-map.json");
}

function teamMapLockPath(root: string): string {
  return path.join(root, ".causehound", "team-map.lock");
}

async function postgresTeamMap(root: string): Promise<PostgresCoordination | null> {
  const { postgresUrl } = storageSettings();
  if (root !== process.cwd() || !postgresUrl) return null;
  const postgres = await PostgresCoordination.fromEnvironment();
  if (postgres) await postgres.migrate(postgresUrl);
  return postgres;
}
