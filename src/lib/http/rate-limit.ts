import { promises as fs } from "node:fs";
import path from "node:path";
import { sha256 } from "@/lib/hash";
import { getTenantPolicy } from "@/lib/tenants/policy";
import { PostgresCoordination } from "@/lib/persistence/postgres-coordination";

export interface RateLimitResult { allowed: boolean; remaining: number; resetAt: number; limit: number }
export interface RateLimiter { check(key: string, limit?: number, windowMs?: number): Promise<RateLimitResult> }

export class FileRateLimiter {
  constructor(private readonly root = process.env.REPOCAUSAL_RATE_LIMIT_DIR ?? path.join(process.cwd(), ".repocausal", "rate-limits"), private readonly now: () => number = Date.now) {}

  async check(key: string, limit = 120, windowMs = 60_000): Promise<RateLimitResult> {
    if (!key.trim()) throw new Error("Rate-limit key is required");
    await fs.mkdir(this.root, { recursive: true, mode: 0o700 });
    const file = path.join(this.root, `${sha256(key)}.json`);
    const release = await this.lock(file);
    try {
      const now = this.now();
      let record = { count: 0, resetAt: now + windowMs };
      try {
        const parsed = JSON.parse(await fs.readFile(file, "utf8")) as { count?: number; resetAt?: number };
        record = { count: Number(parsed.count ?? 0), resetAt: Number(parsed.resetAt ?? record.resetAt) };
      } catch { /* start a new window */ }
      if (record.resetAt <= now) record = { count: 0, resetAt: now + windowMs };
      record.count += 1;
      await fs.writeFile(file, JSON.stringify(record), { mode: 0o600 });
      return { allowed: record.count <= limit, remaining: Math.max(0, limit - record.count), resetAt: record.resetAt, limit };
    } finally { await release(); }
  }

  private async lock(file: string): Promise<() => Promise<void>> {
    const lock = `${file}.lock`;
    for (let attempt = 0; attempt < 100; attempt += 1) {
      try {
        const handle = await fs.open(lock, "wx", 0o600);
        return async () => { await handle.close(); await fs.unlink(lock).catch(() => undefined); };
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
    }
    throw new Error("Rate-limit lock timeout");
  }
}

class PostgresRateLimiter implements RateLimiter {
  constructor(private readonly coordination: PostgresCoordination) {}
  check(key: string, limit = 120, windowMs = 60_000): Promise<RateLimitResult> {
    return this.coordination.checkRateLimit(key, limit, windowMs);
  }
}

export async function enforceRateLimit(request: Request, scope: string): Promise<Response | null> {
  const limit = Number(process.env.REPOCAUSAL_RATE_LIMIT_PER_MINUTE ?? 120);
  if (!Number.isFinite(limit) || limit <= 0) return null;
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || request.headers.get("x-real-ip") || "local";
  const result = await (await configuredRateLimiter()).check(`${scope}:${ip}`, limit, 60_000);
  if (result.allowed) return null;
  return Response.json({ error: "Rate limit exceeded." }, { status: 429, headers: { "Retry-After": String(Math.max(1, Math.ceil((result.resetAt - Date.now()) / 1000))) } });
}

export async function enforceTenantRateLimit(tenant: string, scope: string): Promise<Response | null> {
  const policy = await getTenantPolicy(tenant);
  const fallback = Number(process.env.REPOCAUSAL_RATE_LIMIT_PER_MINUTE ?? 120);
  const limit = policy.webhookRateLimitPerMinute ?? fallback;
  if (!Number.isFinite(limit) || limit <= 0) return null;
  const result = await (await configuredRateLimiter()).check(`${scope}:tenant:${tenant}`, limit, 60_000);
  if (result.allowed) return null;
  return Response.json({ error: "Tenant rate limit exceeded." }, { status: 429, headers: { "Retry-After": String(Math.max(1, Math.ceil((result.resetAt - Date.now()) / 1000))) } });
}

async function configuredRateLimiter(): Promise<RateLimiter> {
  if (!process.env.REPOCAUSAL_POSTGRES_URL) return new FileRateLimiter();
  const coordination = await PostgresCoordination.fromEnvironment();
  if (!coordination) return new FileRateLimiter();
  await coordination.migrate(process.env.REPOCAUSAL_POSTGRES_URL);
  return new PostgresRateLimiter(coordination);
}
