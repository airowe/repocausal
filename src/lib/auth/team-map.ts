import { promises as fs } from "node:fs";
import path from "node:path";
import { z } from "zod";
import { ROLES, type Role } from "./session";

export const TeamMapSchema = z.record(z.string(), z.object({
  role: z.enum(ROLES),
  tenant: z.string().min(1).optional()
}));
export type TeamMap = z.infer<typeof TeamMapSchema>;

export async function loadTeamMap(root = process.cwd()): Promise<TeamMap> {
  if (process.env.REPOCAUSAL_TEAM_MAP) return TeamMapSchema.parse(JSON.parse(process.env.REPOCAUSAL_TEAM_MAP));
  try { return TeamMapSchema.parse(JSON.parse(await fs.readFile(path.join(root, "data", "team-map.json"), "utf8"))); }
  catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return {}; throw error; }
}

export async function saveTeamMap(value: unknown, root = process.cwd()): Promise<TeamMap> {
  const map = TeamMapSchema.parse(value);
  const target = path.join(root, "data", "team-map.json");
  await fs.mkdir(path.dirname(target), { recursive: true });
  const temp = `${target}.${process.pid}.tmp`;
  await fs.writeFile(temp, `${JSON.stringify(map, null, 2)}\n`, { mode: 0o600 });
  await fs.rename(temp, target);
  return map;
}

export function applyTeamMap<T extends { role: Role; tenant: string; groups: string[] }>(identity: T, map: TeamMap): T {
  const matches = identity.groups.flatMap((group) => map[group] ? [{ group, ...map[group] }] : []);
  if (matches.length === 0) return identity;
  const rank = (role: Role) => ROLES.indexOf(role);
  const best = matches.sort((left, right) => rank(right.role) - rank(left.role))[0];
  return { ...identity, role: best.role, tenant: best.tenant ?? identity.tenant };
}
