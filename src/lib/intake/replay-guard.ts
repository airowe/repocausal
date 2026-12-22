import { promises as fs } from "node:fs";
import path from "node:path";
import { sha256 } from "@/lib/hash";
import { PostgresCoordination } from "@/lib/persistence/postgres-coordination";

export interface ReplayGuard { checkAndRemember(key: string): Promise<{ duplicate: boolean; expiresAt: string }> }

export class FileReplayGuard implements ReplayGuard {
  constructor(
    private readonly root = process.env.CAUSEHOUND_WEBHOOK_REPLAY_DIR ?? path.join(process.cwd(), ".causehound", "webhook-replays"),
    private readonly ttlMs = Number(process.env.CAUSEHOUND_WEBHOOK_REPLAY_TTL_MS ?? 10 * 60_000),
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
}

class PostgresReplayGuard implements ReplayGuard {
  constructor(private readonly coordination: PostgresCoordination, private readonly ttlMs: number) {}
  checkAndRemember(key: string): Promise<{ duplicate: boolean; expiresAt: string }> {
    return this.coordination.checkAndRememberReplay(sha256(key), this.ttlMs);
  }
}

export async function createReplayGuard(): Promise<ReplayGuard> {
  if (!process.env.CAUSEHOUND_POSTGRES_URL) return new FileReplayGuard();
  const coordination = await PostgresCoordination.fromEnvironment();
  if (!coordination) return new FileReplayGuard();
  await coordination.migrate(process.env.CAUSEHOUND_POSTGRES_URL);
  return new PostgresReplayGuard(coordination, Number(process.env.CAUSEHOUND_WEBHOOK_REPLAY_TTL_MS ?? 10 * 60_000));
}
