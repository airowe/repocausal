import { promises as fs } from "node:fs";
import path from "node:path";
import { z } from "zod";
import { sha256 } from "@/lib/hash";
import { PostgresCoordination } from "@/lib/persistence/postgres-coordination";

const RevocationSchema = z.object({ version: z.literal(1), entries: z.record(z.string(), z.number()) });
const file = () => process.env.REPOCAUSAL_SESSION_REVOCATION_FILE ?? path.join(process.cwd(), ".repocausal", "auth", "revoked-sessions.json");

export async function revokeSession(token: string, expiresAt: number, tenant = "default"): Promise<void> {
  const postgres = await postgresCoordination();
  if (postgres) {
    await postgres.revokeSession(sha256(token), tenant, expiresAt);
    return;
  }
  const target = file();
  await fs.mkdir(path.dirname(target), { recursive: true, mode: 0o700 });
  const release = await lock(`${target}.lock`);
  try {
    const data = await load();
    data.entries[sha256(token)] = expiresAt;
    const now = Math.floor(Date.now() / 1000);
    for (const [key, expiry] of Object.entries(data.entries)) if (expiry <= now) delete data.entries[key];
    const temp = `${target}.${process.pid}.tmp`;
    await fs.writeFile(temp, `${JSON.stringify(data, null, 2)}\n`, { mode: 0o600 });
    await fs.rename(temp, target);
  } finally { await release(); }
}

export async function isSessionRevoked(token: string): Promise<boolean> {
  const postgres = await postgresCoordination();
  if (postgres) return postgres.isSessionRevoked(sha256(token));
  const entry = (await load()).entries[sha256(token)];
  return typeof entry === "number" && entry > Math.floor(Date.now() / 1000);
}

export async function pruneRevokedSessions(): Promise<number> {
  const postgres = await postgresCoordination();
  if (postgres) return postgres.pruneRevokedSessions();
  const target = file();
  const release = await lock(`${target}.lock`);
  try {
    const data = await load();
    const now = Math.floor(Date.now() / 1000);
    const before = Object.keys(data.entries).length;
    for (const [key, expiry] of Object.entries(data.entries)) if (expiry <= now) delete data.entries[key];
    if (Object.keys(data.entries).length !== before) {
      await fs.mkdir(path.dirname(target), { recursive: true, mode: 0o700 });
      await fs.writeFile(target, `${JSON.stringify(data, null, 2)}\n`, { mode: 0o600 });
    }
    return before - Object.keys(data.entries).length;
  } finally { await release(); }
}

async function postgresCoordination(): Promise<PostgresCoordination | null> {
  if (!process.env.REPOCAUSAL_POSTGRES_URL || process.env.REPOCAUSAL_SESSION_REVOCATION_FILE) return null;
  const coordination = await PostgresCoordination.fromEnvironment();
  if (coordination) await coordination.migrate(process.env.REPOCAUSAL_POSTGRES_URL);
  return coordination;
}

async function load(): Promise<z.infer<typeof RevocationSchema>> {
  try { return RevocationSchema.parse(JSON.parse(await fs.readFile(/* turbopackIgnore: true */ file(), "utf8"))); }
  catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return { version: 1, entries: {} }; throw error; }
}

async function lock(target: string): Promise<() => Promise<void>> {
  await fs.mkdir(path.dirname(target), { recursive: true, mode: 0o700 });
  for (let attempt = 0; attempt < 100; attempt += 1) {
    try {
      const handle = await fs.open(target, "wx", 0o600);
      return async () => { await handle.close(); await fs.unlink(target).catch(() => undefined); };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
  }
  throw new Error("Session revocation lock timeout");
}
