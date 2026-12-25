import { afterEach, describe, expect, it } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { FileJobQueue } from "@/lib/jobs/durable-queue";
import { PostgresJobQueue } from "@/lib/jobs/postgres-queue";
import type { SqlClient } from "@/lib/intake/postgres-store";
import {
  runDatabaseInterrupt,
  runQueueSaturation,
  runWebhookFlood,
  runWorkerKill
} from "@/lib/performance/chaos-harness";

const tempDirs: string[] = [];
afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

async function tempRoot(prefix: string): Promise<string> {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), prefix));
  tempDirs.push(root);
  return root;
}

describe("queue saturation", () => {
  it("drains a saturated file queue without duplicates and keeps snapshots bounded", async () => {
    const queue = new FileJobQueue(await tempRoot("causehound-chaos-saturation-"));
    const result = await runQueueSaturation({ queue, jobs: 40, concurrency: 4, handlerMs: 2, tenant: "acme", snapshotLimit: 10 });
    expect(result).toMatchObject({
      jobs: 40,
      concurrency: 4,
      processed: 40,
      failed: 0,
      completed: 40,
      duplicates: 0,
      snapshotLimit: 10,
      snapshotBounded: true
    });
    expect(result.snapshotMaxJobs).toBeLessThanOrEqual(10);
    expect(result.jobsPerSecond).toBeGreaterThan(0);
    expect(result.drainMs).toBeGreaterThan(0);
  }, 30_000);

  it("drains a saturated PostgreSQL queue", async () => {
    const db = new PGlite();
    const client: SqlClient = {
      query: async (text, values) => {
        const result = await db.query(text, values);
        return { rows: result.rows as never, rowCount: result.affectedRows ?? null };
      }
    };
    try {
      const queue = new PostgresJobQueue(client);
      await queue.migrate();
      const result = await runQueueSaturation({ queue, jobs: 20, concurrency: 2, handlerMs: 0, tenant: "acme", snapshotLimit: 5 });
      expect(result.completed).toBe(20);
      expect(result.duplicates).toBe(0);
      expect(result.snapshotBounded).toBe(true);
      expect(result.snapshotMaxJobs).toBeLessThanOrEqual(5);
    } finally {
      await db.close();
    }
  }, 30_000);
});

describe("worker kill recovery", () => {
  it("reclaims an abandoned lease after a worker is killed with SIGKILL", async () => {
    const root = await tempRoot("causehound-chaos-kill-");
    const queue = new FileJobQueue(root);
    const result = await runWorkerKill({ queue, backend: "file", target: root, tenant: "acme", leaseMs: 1_500 });
    expect(result.victimSignal).toBe("SIGKILL");
    expect(result.claimBlockedBeforeExpiry).toBe(true);
    expect(result.attemptsAfterReclaim).toBe(2);
    expect(result.finalStatus).toBe("succeeded");
    expect(result.recovered).toBe(true);
  }, 30_000);
});

describe("webhook flood", () => {
  it("observes rate limiting while keeping health independent", async () => {
    let webhookCalls = 0;
    const fetchImpl = (async (input: string | URL | Request) => {
      const url = String(input);
      if (url.endsWith("/api/health")) return new Response(JSON.stringify({ status: "ok" }), { status: 200 });
      webhookCalls += 1;
      if (webhookCalls > 4) return new Response(JSON.stringify({ error: "Rate limit exceeded." }), { status: 429, headers: { "Retry-After": "60" } });
      return new Response(JSON.stringify({ accepted: true }), { status: 202 });
    }) as typeof fetch;
    const result = await runWebhookFlood({ baseUrl: "http://causehound.test", webhookSecret: "secret", requests: 10, concurrency: 2, fetchImpl });
    expect(result).toMatchObject({ requests: 10, accepted: 4, rateLimited: 6, otherErrors: 0, healthAfter: 200, pass: true });
    expect(result.retryAfterValues).toEqual(["60", "60", "60", "60", "60", "60"]);
  });

  it("counts non-accepted statuses and network errors as failures", async () => {
    let calls = 0;
    const fetchImpl = (async (input: string | URL | Request) => {
      const url = String(input);
      if (url.endsWith("/api/health")) return new Response("{}", { status: 200 });
      calls += 1;
      if (calls === 1) return new Response("{}", { status: 500 });
      if (calls === 2) throw new Error("offline");
      return new Response("{}", { status: 429, headers: { "Retry-After": "5" } });
    }) as typeof fetch;
    const result = await runWebhookFlood({ baseUrl: "http://causehound.test", webhookSecret: "secret", requests: 4, concurrency: 1, fetchImpl });
    expect(result).toMatchObject({ accepted: 0, rateLimited: 2, otherErrors: 2, healthAfter: 200, pass: false });
    expect(result.statuses).toEqual({ "500": 1, "network-error": 1, "429": 2 });
  });
});

describe("database interruption", () => {
  it("keeps liveness, fails readiness, rejects writes without leaking credentials and recovers", async () => {
    let databaseUp = true;
    const postgresUrl = "postgres://causehound:top-secret-password@127.0.0.1:5432/causehound";
    const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/api/health")) return new Response(JSON.stringify({ status: "ok" }), { status: 200 });
      if (url.endsWith("/api/health/ready")) {
        return databaseUp
          ? new Response(JSON.stringify({ status: "ready", checks: [{ name: "incident-store", status: "ok" }] }), { status: 200 })
          : new Response(JSON.stringify({ status: "not-ready", checks: [{ name: "incident-store", status: "error" }] }), { status: 503 });
      }
      if (url.endsWith("/api/webhooks/incidents")) {
        if (!databaseUp) return new Response(JSON.stringify({ error: "Webhook payload could not be processed." }), { status: 422 });
        const body = JSON.parse(String(init?.body ?? "{}")) as { id: string };
        return new Response(JSON.stringify({ accepted: true, incidentId: body.id }), { status: 202 });
      }
      return new Response("not found", { status: 404 });
    }) as typeof fetch;

    const result = await runDatabaseInterrupt({
      baseUrl: "http://causehound.test",
      postgresUrl,
      pgDataDir: "/tmp/unused",
      webhookSecret: "secret",
      fetchImpl,
      stopDatabase: async () => { databaseUp = false; },
      startDatabase: async () => { databaseUp = true; },
      verifyPersistence: async (incidentId) => incidentId.startsWith("chaos-db-")
    });
    expect(result.baselineHealth).toBe(200);
    expect(result.baselineReady).toBe(200);
    expect(result.healthDuringOutage.status).toBe(200);
    expect(result.readyDuringOutage).toMatchObject({ status: 503, leakedSecret: false });
    expect(result.readyDuringOutage.checks).toEqual([{ name: "incident-store", status: "error" }]);
    expect(result.webhookDuringOutage.status).toBe(422);
    expect(result.webhookDuringOutage.leakedSecret).toBe(false);
    expect(result.readyAfter).toBe(200);
    expect(result.webhookAfter.status).toBe(202);
    expect(result.persistedIncident).toBe(true);
    expect(result.pass).toBe(true);
  });

  it("fails when an outage response leaks the database password", async () => {
    let databaseUp = true;
    const postgresUrl = "postgres://causehound:top-secret-password@127.0.0.1:5432/causehound";
    const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/api/health")) return new Response(JSON.stringify({ status: "ok" }), { status: 200 });
      if (url.endsWith("/api/health/ready")) {
        return databaseUp
          ? new Response(JSON.stringify({ status: "ready", checks: [] }), { status: 200 })
          : new Response(JSON.stringify({ error: `connect failed for ${postgresUrl}`, checks: [] }), { status: 503 });
      }
      if (url.endsWith("/api/webhooks/incidents")) {
        if (!databaseUp) return new Response(JSON.stringify({ error: "Webhook payload could not be processed." }), { status: 422 });
        const body = JSON.parse(String(init?.body ?? "{}")) as { id: string };
        return new Response(JSON.stringify({ accepted: true, incidentId: body.id }), { status: 202 });
      }
      return new Response("not found", { status: 404 });
    }) as typeof fetch;
    const result = await runDatabaseInterrupt({
      baseUrl: "http://causehound.test",
      postgresUrl,
      pgDataDir: "/tmp/unused",
      webhookSecret: "secret",
      fetchImpl,
      stopDatabase: async () => { databaseUp = false; },
      startDatabase: async () => { databaseUp = true; },
      verifyPersistence: async () => true
    });
    expect(result.readyDuringOutage.leakedSecret).toBe(true);
    expect(result.pass).toBe(false);
  });
});
