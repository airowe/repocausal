import { promises as fs } from "node:fs";
import path from "node:path";
import { sha256 } from "@/lib/hash";
import { getTenantPolicy } from "@/lib/tenants/policy";
import { PostgresCoordination } from "@/lib/persistence/postgres-coordination";
import { acquireFileLock } from "@/lib/persistence/file-lock";
import { runtimeEnvironment } from "@/lib/runtime/config";
import { DEFAULT_RATE_LIMIT_PER_MINUTE, resolvedRateLimitPerMinute, storageSettings } from "@/lib/runtime/settings";

export interface RateLimitResult { allowed: boolean; remaining: number; resetAt: number; limit: number }
export interface RateLimiter { check(key: string, limit?: number, windowMs?: number): Promise<RateLimitResult> }

export class FileRateLimiter {
  constructor(private readonly root = storageSettings().rateLimitDir, private readonly now: () => number = Date.now) {}

  async check(key: string, limit = DEFAULT_RATE_LIMIT_PER_MINUTE, windowMs = 60_000): Promise<RateLimitResult> {
    if (!key.trim()) throw new Error("Rate-limit key is required");
    await fs.mkdir(this.root, { recursive: true, mode: 0o700 });
    const file = path.join(this.root, `${sha256(key)}.json`);
    const release = await acquireFileLock(`${file}.lock`, { pollMs: 10 });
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

  async pruneExpired(): Promise<number> {
    const now = this.now();
    const names = await fs.readdir(this.root).catch(() => [] as string[]);
    let removed = 0;
    for (const name of names) {
      if (!name.endsWith(".json")) continue;
      const file = path.join(this.root, name);
      try {
        const parsed = JSON.parse(await fs.readFile(file, "utf8")) as { resetAt?: number };
        if (Number.isFinite(parsed.resetAt) && Number(parsed.resetAt) <= now) {
          await fs.rm(file, { force: true });
          removed += 1;
        }
      } catch { /* leave malformed or in-flight records for the next request */ }
    }
    return removed;
  }
}

class PostgresRateLimiter implements RateLimiter {
  constructor(private readonly coordination: PostgresCoordination) {}
  check(key: string, limit = DEFAULT_RATE_LIMIT_PER_MINUTE, windowMs = 60_000): Promise<RateLimitResult> {
    return this.coordination.checkRateLimit(key, limit, windowMs);
  }
}

export function intakeCredentialBucket(request: Request): string {
  const material = [
    request.headers.get("authorization"),
    request.headers.get("x-hub-signature-256"),
    request.headers.get("sentry-hook-signature"),
    request.headers.get("x-causehound-signature"),
    request.headers.get("x-causehound-secret"),
    request.headers.get("x-slack-signature")
  ].filter(Boolean).join("|") || "anonymous";
  return sha256(material).slice(0, 16);
}

export async function enforceRateLimit(request: Request, scope: string, bucket?: string): Promise<Response | null> {
  let result: RateLimitResult;
  try {
    const limit = resolvedRateLimitPerMinute();
    result = await checkRateLimit(`${scope}:${clientAddress(request)}${bucket ? `:${bucket}` : ""}`, limit, 60_000);
  } catch {
    return rateLimitUnavailable();
  }
  if (result.allowed) return null;
  return Response.json({ error: "Rate limit exceeded." }, { status: 429, headers: { "Retry-After": String(Math.max(1, Math.ceil((result.resetAt - Date.now()) / 1000))) } });
}

export async function enforceTenantRateLimit(tenant: string, scope: string): Promise<Response | null> {
  let result: RateLimitResult;
  try {
    const policy = await getTenantPolicy(tenant);
    const limit = policy.webhookRateLimitPerMinute ?? resolvedRateLimitPerMinute();
    result = await checkRateLimit(`${scope}:tenant:${tenant}`, limit, 60_000);
  } catch {
    return rateLimitUnavailable();
  }
  if (result.allowed) return null;
  return Response.json({ error: "Tenant rate limit exceeded." }, { status: 429, headers: { "Retry-After": String(Math.max(1, Math.ceil((result.resetAt - Date.now()) / 1000))) } });
}

function rateLimitUnavailable(): Response {
  return Response.json({ error: "Rate limiting is temporarily unavailable.", code: "RATE_LIMIT_UNAVAILABLE" }, { status: 503, headers: { "Retry-After": "1" } });
}

export async function checkRateLimit(key: string, limit: number, windowMs: number): Promise<RateLimitResult> {
  return (await configuredRateLimiter()).check(key, limit, windowMs);
}

export function clientAddress(request: Request, env: Record<string, string | undefined> = runtimeEnvironment()): string {
  const hops = Number(env.CAUSEHOUND_TRUSTED_PROXY_HOPS ?? 0);
  if (!Number.isInteger(hops) || hops < 1) return "direct";
  const forwarded = (request.headers.get("x-forwarded-for") ?? "").split(",").map((item) => item.trim()).filter(Boolean);
  if (forwarded.length >= hops) return forwarded[forwarded.length - hops];
  return request.headers.get("x-real-ip")?.trim() || "direct";
}

async function configuredRateLimiter(): Promise<RateLimiter> {
  const { postgresUrl } = storageSettings();
  if (!postgresUrl) return new FileRateLimiter();
  const coordination = await PostgresCoordination.fromEnvironment();
  if (!coordination) return new FileRateLimiter();
  await coordination.migrate(postgresUrl);
  return new PostgresRateLimiter(coordination);
}
