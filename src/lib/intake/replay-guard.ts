import { promises as fs } from "node:fs";
import path from "node:path";
import { sha256 } from "@/lib/hash";
import { PostgresCoordination } from "@/lib/persistence/postgres-coordination";
import { resolvedReplayTtlMs, storageSettings } from "@/lib/runtime/settings";

export interface ReplayGuard {
  checkAndRemember(key: string): Promise<{ duplicate: boolean; expiresAt: string }>;
  forget(key: string): Promise<void>;
}

export class FileReplayGuard implements ReplayGuard {
  constructor(
    private readonly root = storageSettings().replayDir,
    private readonly ttlMs = resolvedReplayTtlMs(),
    private readonly now: () => number = Date.now
  ) {}

  async checkAndRemember(key: string): Promise<{ duplicate: boolean; expiresAt: string }> {
    if (!key.trim()) throw new Error("Replay key is required");
    await fs.mkdir(this.root, { recursive: true, mode: 0o700 });
    const file = path.join(this.root, `${sha256(key)}.json`);
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const expiresAt = new Date(this.now() + this.ttlMs).toISOString();
      try {
        const handle = await fs.open(file, "wx", 0o600);
        await handle.writeFile(JSON.stringify({ key: sha256(key), expiresAt }));
        await handle.close();
        return { duplicate: false, expiresAt };
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
        try {
          const existing = JSON.parse(await fs.readFile(file, "utf8")) as { expiresAt?: string };
          if (existing.expiresAt && Date.parse(existing.expiresAt) > this.now()) return { duplicate: true, expiresAt: existing.expiresAt };
        } catch { /* remove a torn record below */ }
        await fs.unlink(file).catch(() => undefined);
      }
    }
    return { duplicate: true, expiresAt: new Date(this.now() + this.ttlMs).toISOString() };
  }

  async forget(key: string): Promise<void> {
    if (!key.trim()) return;
    await fs.rm(path.join(this.root, `${sha256(key)}.json`), { force: true });
  }

  async pruneExpired(): Promise<number> {
    const now = this.now();
    const names = await fs.readdir(this.root).catch(() => [] as string[]);
    let removed = 0;
    for (const name of names) {
      if (!name.endsWith(".json")) continue;
      const file = path.join(this.root, name);
      try {
        const parsed = JSON.parse(await fs.readFile(file, "utf8")) as { expiresAt?: string };
        const expiresAt = Date.parse(parsed.expiresAt ?? "");
        if (Number.isFinite(expiresAt) && expiresAt <= now) {
          await fs.rm(file, { force: true });
          removed += 1;
        }
      } catch { /* leave malformed records for the next delivery */ }
    }
    return removed;
  }
}

class PostgresReplayGuard implements ReplayGuard {
  constructor(private readonly coordination: PostgresCoordination, private readonly ttlMs: number) {}
  checkAndRemember(key: string): Promise<{ duplicate: boolean; expiresAt: string }> {
    return this.coordination.checkAndRememberReplay(sha256(key), this.ttlMs);
  }
  forget(key: string): Promise<void> {
    return this.coordination.forgetReplay(sha256(key));
  }
}

export async function createReplayGuard(): Promise<ReplayGuard> {
  const { postgresUrl } = storageSettings();
  const ttlMs = resolvedReplayTtlMs();
  if (!postgresUrl) return new FileReplayGuard();
  const coordination = await PostgresCoordination.fromEnvironment();
  if (!coordination) return new FileReplayGuard();
  await coordination.migrate(postgresUrl);
  return new PostgresReplayGuard(coordination, ttlMs);
}
