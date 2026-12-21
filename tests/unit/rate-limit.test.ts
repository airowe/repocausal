import { afterEach, describe, expect, it } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { checkRateLimit, clientAddress, enforceRateLimit, enforceTenantRateLimit, FileRateLimiter } from "@/lib/http/rate-limit";

const tempDirs: string[] = [];
afterEach(async () => { await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true }))); });

describe("file rate limiter", () => {
  it("enforces a window atomically and resets after expiry", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "repocausal-rate-"));
    tempDirs.push(root);
    let now = 1_000;
    const limiter = new FileRateLimiter(root, () => now);
    expect(await limiter.check("webhook:ip", 2, 100)).toMatchObject({ allowed: true, remaining: 1 });
    expect(await limiter.check("webhook:ip", 2, 100)).toMatchObject({ allowed: true, remaining: 0 });
    expect(await limiter.check("webhook:ip", 2, 100)).toMatchObject({ allowed: false, remaining: 0 });
    now += 101;
    expect(await limiter.check("webhook:ip", 2, 100)).toMatchObject({ allowed: true, remaining: 1 });
    expect((await fs.stat(path.join(root, (await fs.readdir(root)).find((name) => name.endsWith('.json'))!))).mode & 0o777).toBe(0o600);
  });
});

describe("client identity", () => {
  it("ignores forwarding headers unless the deployment declares trusted proxy hops", () => {
    const request = new Request("https://app.example", { headers: { "x-forwarded-for": "spoofed, client, proxy", "x-real-ip": "real" } });
    expect(clientAddress(request, {})).toBe("direct");
    expect(clientAddress(request, { REPOCAUSAL_TRUSTED_PROXY_HOPS: "2" })).toBe("client");
    expect(clientAddress(new Request("https://app.example", { headers: { "x-real-ip": "real" } }), { REPOCAUSAL_TRUSTED_PROXY_HOPS: "1" })).toBe("real");
  });
});

describe("HTTP rate-limit enforcement", () => {
  it("returns Retry-After when a request limit is exceeded and disables non-positive limits", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "repocausal-rate-route-"));
    tempDirs.push(root);
    const previous = { dir: process.env.REPOCAUSAL_RATE_LIMIT_DIR, limit: process.env.REPOCAUSAL_RATE_LIMIT_PER_MINUTE, pg: process.env.REPOCAUSAL_POSTGRES_URL };
    process.env.REPOCAUSAL_RATE_LIMIT_DIR = root;
    process.env.REPOCAUSAL_RATE_LIMIT_PER_MINUTE = "1";
    delete process.env.REPOCAUSAL_POSTGRES_URL;
    try {
      const request = () => new Request("https://app.example/api/webhooks/incidents", { headers: { authorization: "Bearer x" } });
      expect(await enforceRateLimit(request(), "webhook-test")).toBeNull();
      const limited = await enforceRateLimit(request(), "webhook-test");
      expect(limited?.status).toBe(429);
      expect(Number(limited?.headers.get("retry-after"))).toBeGreaterThanOrEqual(1);
      expect(await limited?.json()).toEqual({ error: "Rate limit exceeded." });

      process.env.REPOCAUSAL_RATE_LIMIT_PER_MINUTE = "0";
      expect(await enforceRateLimit(request(), "webhook-test")).toBeNull();
    } finally {
      for (const [name, value] of Object.entries({ REPOCAUSAL_RATE_LIMIT_DIR: previous.dir, REPOCAUSAL_RATE_LIMIT_PER_MINUTE: previous.limit, REPOCAUSAL_POSTGRES_URL: previous.pg })) {
        if (value === undefined) delete process.env[name]; else process.env[name] = value;
      }
    }
  });

  it("applies tenant policy overrides and returns a tenant-specific 429", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "repocausal-rate-tenant-"));
    tempDirs.push(root);
    await fs.mkdir(path.join(root, "data", "rate-limits"), { recursive: true });
    await fs.writeFile(path.join(root, "data", "tenant-policies.json"), JSON.stringify({ acme: { webhookRateLimitPerMinute: 2 } }));
    const previous = { cwd: process.cwd(), dir: process.env.REPOCAUSAL_RATE_LIMIT_DIR, limit: process.env.REPOCAUSAL_RATE_LIMIT_PER_MINUTE, pg: process.env.REPOCAUSAL_POSTGRES_URL };
    process.chdir(root);
    process.env.REPOCAUSAL_RATE_LIMIT_DIR = path.join(root, "data", "rate-limits");
    process.env.REPOCAUSAL_RATE_LIMIT_PER_MINUTE = "120";
    delete process.env.REPOCAUSAL_POSTGRES_URL;
    try {
      expect(await enforceTenantRateLimit("acme", "mobile-test")).toBeNull();
      expect(await enforceTenantRateLimit("acme", "mobile-test")).toBeNull();
      const limited = await enforceTenantRateLimit("acme", "mobile-test");
      expect(limited?.status).toBe(429);
      expect(await limited?.json()).toEqual({ error: "Tenant rate limit exceeded." });
      expect(await enforceTenantRateLimit("other", "mobile-test")).toBeNull();
      expect((await checkRateLimit("direct-test", 1, 60_000)).remaining).toBe(0);
    } finally {
      process.chdir(previous.cwd);
      for (const [name, value] of Object.entries({ REPOCAUSAL_RATE_LIMIT_DIR: previous.dir, REPOCAUSAL_RATE_LIMIT_PER_MINUTE: previous.limit, REPOCAUSAL_POSTGRES_URL: previous.pg })) {
        if (value === undefined) delete process.env[name]; else process.env[name] = value;
      }
    }
  });
});
