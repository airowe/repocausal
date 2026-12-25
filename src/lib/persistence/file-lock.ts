import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";

interface LockRecord {
  token: string;
  pid: number;
  host: string;
  createdAt: string;
  expiresAt: string;
}

export interface FileLockOptions {
  timeoutMs?: number;
  staleMs?: number;
  pollMs?: number;
  now?: () => number;
}

export async function acquireFileLock(target: string, options: FileLockOptions = {}): Promise<() => Promise<void>> {
  const timeoutMs = options.timeoutMs ?? 5_000;
  const staleMs = options.staleMs ?? 5 * 60_000;
  const pollMs = options.pollMs ?? 20;
  const now = options.now ?? Date.now;
  const token = randomUUID();
  const deadline = now() + timeoutMs;
  await fs.mkdir(path.dirname(target), { recursive: true, mode: 0o700 });
  while (now() < deadline) {
    const record: LockRecord = { token, pid: process.pid, host: os.hostname(), createdAt: new Date(now()).toISOString(), expiresAt: new Date(now() + staleMs).toISOString() };
    try {
      const handle = await fs.open(target, "wx", 0o600);
      try { await handle.writeFile(JSON.stringify(record)); } finally { await handle.close(); }
      return async () => {
        const current = await readLock(target);
        if (current?.token === token) await fs.unlink(target).catch(() => undefined);
      };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      if (await isStale(target, now, staleMs)) await reclaim(target, token);
      await new Promise((resolve) => setTimeout(resolve, pollMs));
    }
  }
  throw new Error(`Timed out waiting for file lock: ${path.basename(target)}`);
}

async function isStale(target: string, now: () => number, staleMs: number): Promise<boolean> {
  const record = await readLock(target);
  if (record) {
    const expiresAt = Date.parse(record.expiresAt);
    if (Number.isFinite(expiresAt)) return expiresAt <= now();
  }
  try { return now() - (await fs.stat(target)).mtimeMs >= staleMs; }
  catch { return false; }
}

async function reclaim(target: string, token: string): Promise<void> {
  const current = await readLock(target);
  const moved = `${target}.stale.${token}`;
  try {
    await fs.rename(target, moved);
    const movedLock = await readLock(moved);
    if (current?.token && movedLock?.token && current.token !== movedLock.token) {
      await fs.rename(moved, target).catch(() => undefined);
      return;
    }
    await fs.unlink(moved).catch(() => undefined);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
}

async function readLock(target: string): Promise<LockRecord | null> {
  try {
    const value = JSON.parse(await fs.readFile(target, "utf8")) as Partial<LockRecord>;
    return typeof value.token === "string" && typeof value.expiresAt === "string"
      ? { token: value.token, pid: Number(value.pid ?? 0), host: String(value.host ?? ""), createdAt: String(value.createdAt ?? ""), expiresAt: value.expiresAt }
      : null;
  } catch {
    return null;
  }
}
