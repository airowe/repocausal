import { afterEach, describe, expect, it } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { checkRateLimit, clientAddress, enforceRateLimit, enforceTenantRateLimit, FileRateLimiter } from "@/lib/http/rate-limit";
import { closeAllPostgresPools } from "@/lib/db/postgres";
import { POST as login } from "@/app/api/auth/login/route";
import { DEFAULT_RATE_LIMIT_PER_MINUTE } from "@/lib/runtime/settings";

const tempDirs: string[] = [];
afterEach(async () => { await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true }))); });

describe("file rate limiter", () => {
  it("enforces a window atomically and resets after expiry", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "causehound-rate-"));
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

  it("prunes expired rate-limit windows and keeps active ones", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "causehound-rate-prune-"));
    tempDirs.push(root);
    let now = 10_000;
    const limiter = new FileRateLimiter(root, () => now);
    await limiter.check("expired", 2, 100);
    await limiter.check("live", 2, 5_000);
    now = 10_101;
    expect(await limiter.pruneExpired()).toBe(1);
    expect((await fs.readdir(root)).filter((name) => name.endsWith(".json"))).toHaveLength(1);
    expect(await limiter.pruneExpired()).toBe(0);
  });
});

describe("client identity", () => {
  it("ignores forwarding headers unless the deployment declares trusted proxy hops", () => {
    const request = new Request("https://app.example", { headers: { "x-forwarded-for": "spoofed, client, proxy", "x-real-ip": "real" } });
    expect(clientAddress(request, {})).toBe("direct");
    expect(clientAddress(request, { CAUSEHOUND_TRUSTED_PROXY_HOPS: "2" })).toBe("client");
    expect(clientAddress(new Request("https://app.example", { headers: { "x-real-ip": "real" } }), { CAUSEHOUND_TRUSTED_PROXY_HOPS: "1" })).toBe("real");
  });
});

describe("HTTP rate-limit enforcement", () => {
  it("returns Retry-After when a request limit is exceeded and rejects non-positive limits", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "causehound-rate-route-"));
    tempDirs.push(root);
    const previous = { dir: process.env.CAUSEHOUND_RATE_LIMIT_DIR, limit: process.env.CAUSEHOUND_RATE_LIMIT_PER_MINUTE, pg: process.env.CAUSEHOUND_POSTGRES_URL };
    process.env.CAUSEHOUND_RATE_LIMIT_DIR = root;
    process.env.CAUSEHOUND_RATE_LIMIT_PER_MINUTE = "1";
    delete process.env.CAUSEHOUND_POSTGRES_URL;
    try {
      const request = () => new Request("https://app.example/api/webhooks/incidents", { headers: { authorization: "Bearer x" } });
      expect(await enforceRateLimit(request(), "webhook-test")).toBeNull();
      const limited = await enforceRateLimit(request(), "webhook-test");
      expect(limited?.status).toBe(429);
      expect(Number(limited?.headers.get("retry-after"))).toBeGreaterThanOrEqual(1);
      expect(await limited?.json()).toEqual({ error: "Rate limit exceeded." });

      process.env.CAUSEHOUND_RATE_LIMIT_PER_MINUTE = "0";
      expect((await enforceRateLimit(request(), "webhook-test"))?.status).toBe(503);
      expect((await enforceTenantRateLimit("acme", "tenant-limit-test"))?.status).toBe(503);
      process.env.CAUSEHOUND_RATE_LIMIT_PER_MINUTE = "abc";
      const invalid = await enforceRateLimit(request(), "webhook-test");
      expect(invalid?.status).toBe(503);
      expect(await invalid?.json()).toEqual({ error: "Rate limiting is temporarily unavailable.", code: "RATE_LIMIT_UNAVAILABLE" });
    } finally {
      for (const [name, value] of Object.entries({ CAUSEHOUND_RATE_LIMIT_DIR: previous.dir, CAUSEHOUND_RATE_LIMIT_PER_MINUTE: previous.limit, CAUSEHOUND_POSTGRES_URL: previous.pg })) {
        if (value === undefined) delete process.env[name]; else process.env[name] = value;
      }
    }
  });

  it("uses the default limit when the rate-limit setting is blank", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "causehound-rate-blank-"));
    tempDirs.push(root);
    const previous = { dir: process.env.CAUSEHOUND_RATE_LIMIT_DIR, limit: process.env.CAUSEHOUND_RATE_LIMIT_PER_MINUTE, pg: process.env.CAUSEHOUND_POSTGRES_URL };
    process.env.CAUSEHOUND_RATE_LIMIT_DIR = root;
    process.env.CAUSEHOUND_RATE_LIMIT_PER_MINUTE = "";
    delete process.env.CAUSEHOUND_POSTGRES_URL;
    try {
      const request = () => new Request("https://app.example/api/webhooks/incidents", { headers: { authorization: "Bearer x" } });
      for (let index = 0; index < DEFAULT_RATE_LIMIT_PER_MINUTE; index += 1) {
        expect(await enforceRateLimit(request(), "blank-limit")).toBeNull();
      }
      const limited = await enforceRateLimit(request(), "blank-limit");
      expect(limited?.status).toBe(429);
    } finally {
      for (const [name, value] of Object.entries({ CAUSEHOUND_RATE_LIMIT_DIR: previous.dir, CAUSEHOUND_RATE_LIMIT_PER_MINUTE: previous.limit, CAUSEHOUND_POSTGRES_URL: previous.pg })) {
        if (value === undefined) delete process.env[name]; else process.env[name] = value;
      }
    }
  });

  it("fails closed with a generic 503 when the shared limiter backend is unavailable", async () => {
    const previous = { pg: process.env.CAUSEHOUND_POSTGRES_URL, timeout: process.env.CAUSEHOUND_POSTGRES_CONNECT_TIMEOUT_MS, limit: process.env.CAUSEHOUND_RATE_LIMIT_PER_MINUTE, secret: process.env.CAUSEHOUND_SESSION_SECRET };
    process.env.CAUSEHOUND_POSTGRES_URL = `postgres://user:super-secret@127.0.0.1:1/unavailable?application_name=rate-limit-test-${process.pid}`;
    process.env.CAUSEHOUND_POSTGRES_CONNECT_TIMEOUT_MS = "100";
    process.env.CAUSEHOUND_RATE_LIMIT_PER_MINUTE = "120";
    process.env.CAUSEHOUND_SESSION_SECRET = "test-session-secret-at-least-24-chars";
    try {
      const limited = await enforceRateLimit(new Request("https://app.example/api/webhooks/incidents"), "webhook-unavailable");
      expect(limited?.status).toBe(503);
      expect(limited?.headers.get("retry-after")).toBe("1");
      expect(await limited?.json()).toEqual({ error: "Rate limiting is temporarily unavailable.", code: "RATE_LIMIT_UNAVAILABLE" });

      const tenantLimited = await enforceTenantRateLimit("acme", "incidents-unavailable");
      expect(tenantLimited?.status).toBe(503);
      expect(await tenantLimited?.json()).toEqual({ error: "Rate limiting is temporarily unavailable.", code: "RATE_LIMIT_UNAVAILABLE" });

      const loginLimited = await login(new Request("http://localhost/api/auth/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ token: "anything" })
      }));
      expect(loginLimited.status).toBe(503);
      expect(await loginLimited.json()).toEqual({ error: "Authentication is temporarily unavailable." });
    } finally {
      await closeAllPostgresPools();
      for (const [name, value] of Object.entries({ CAUSEHOUND_POSTGRES_URL: previous.pg, CAUSEHOUND_POSTGRES_CONNECT_TIMEOUT_MS: previous.timeout, CAUSEHOUND_RATE_LIMIT_PER_MINUTE: previous.limit, CAUSEHOUND_SESSION_SECRET: previous.secret })) {
        if (value === undefined) delete process.env[name]; else process.env[name] = value;
      }
    }
  });

  it("applies tenant policy overrides and returns a tenant-specific 429", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "causehound-rate-tenant-"));
    tempDirs.push(root);
    await fs.mkdir(path.join(root, "data", "rate-limits"), { recursive: true });
    await fs.writeFile(path.join(root, "data", "tenant-policies.json"), JSON.stringify({ acme: { webhookRateLimitPerMinute: 2 } }));
    const previous = { cwd: process.cwd(), dir: process.env.CAUSEHOUND_RATE_LIMIT_DIR, limit: process.env.CAUSEHOUND_RATE_LIMIT_PER_MINUTE, pg: process.env.CAUSEHOUND_POSTGRES_URL };
    process.chdir(root);
    process.env.CAUSEHOUND_RATE_LIMIT_DIR = path.join(root, "data", "rate-limits");
    process.env.CAUSEHOUND_RATE_LIMIT_PER_MINUTE = "120";
    delete process.env.CAUSEHOUND_POSTGRES_URL;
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
      for (const [name, value] of Object.entries({ CAUSEHOUND_RATE_LIMIT_DIR: previous.dir, CAUSEHOUND_RATE_LIMIT_PER_MINUTE: previous.limit, CAUSEHOUND_POSTGRES_URL: previous.pg })) {
        if (value === undefined) delete process.env[name]; else process.env[name] = value;
      }
    }
  });
});
