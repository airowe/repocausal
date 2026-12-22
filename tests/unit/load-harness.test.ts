import { afterEach, describe, expect, it } from "vitest";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import {
  buildScenarioPlan,
  createWebhookPayload,
  formatLoadReport,
  loginSession,
  parsePrometheusMetrics,
  percentile,
  queueMetricsFromPrometheus,
  readProcessRssMb,
  runLoadTest,
  scrapeQueueMetrics,
  summarizeLatency,
  summarizeRequests
} from "@/lib/performance/load-harness";

let server: Server | null = null;

afterEach(async () => {
  if (server) await new Promise<void>((resolve) => server!.close(() => resolve()));
  server = null;
});

async function startServer(handler: (request: IncomingMessage, response: ServerResponse, body: string) => void): Promise<string> {
  server = createServer(async (request, response) => {
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(chunk as Buffer);
    handler(request, response, Buffer.concat(chunks).toString("utf8"));
  });
  await new Promise<void>((resolve) => server!.listen(0, "127.0.0.1", resolve));
  const address = server.address() as AddressInfo;
  return `http://127.0.0.1:${address.port}`;
}

describe("load harness math", () => {
  it("computes nearest-rank percentiles and latency summaries", () => {
    const values = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
    expect(percentile(values, 0.5)).toBe(5);
    expect(percentile(values, 0.95)).toBe(10);
    expect(percentile(values, 0.99)).toBe(10);
    expect(percentile([], 0.5)).toBe(0);
    expect(summarizeLatency([10, 20, 30, 40])).toEqual({ minMs: 10, meanMs: 25, p50Ms: 20, p95Ms: 40, p99Ms: 40, maxMs: 40 });
    expect(summarizeLatency([])).toEqual({ minMs: 0, meanMs: 0, p50Ms: 0, p95Ms: 0, p99Ms: 0, maxMs: 0 });
  });

  it("summarizes requests, error rates and status codes", () => {
    const summary = summarizeRequests([
      { scenario: "health", status: 200, ok: true, latencyMs: 10, bytes: 100, error: null },
      { scenario: "health", status: 500, ok: false, latencyMs: 30, bytes: 20, error: null },
      { scenario: "webhook", status: 0, ok: false, latencyMs: 20, bytes: 0, error: "TypeError: fetch failed" }
    ]);
    expect(summary).toMatchObject({
      requests: 3,
      ok: 1,
      errors: 2,
      errorRate: 0.67,
      bytes: 120,
      statuses: { "200": 1, "500": 1, "network-error": 1 },
      minMs: 10,
      p50Ms: 20,
      p95Ms: 30,
      maxMs: 30
    });
  });

  it("parses Prometheus labels and extracts Huse queue metrics", () => {
    const text = [
      "# HELP causehound_huse_oldest_job_age_seconds Age of the oldest queued or running job.",
      "# TYPE causehound_huse_oldest_job_age_seconds gauge",
      'causehound_huse_oldest_job_age_seconds{tenant="acme"} 42',
      'causehound_huse_jobs{tenant="acme",status="queued"} 7',
      'causehound_huse_jobs{tenant="acme",status="running"} 2',
      'causehound_huse_approval_waiting{tenant="acme"} 1',
      'causehound_huse_oldest_approval_age_seconds{tenant="acme"} 12',
      'causehound_build_info{version="0.1.0"} 1'
    ].join("\n");
    const samples = parsePrometheusMetrics(text);
    expect(samples).toHaveLength(6);
    expect(samples[0]).toEqual({ name: "causehound_huse_oldest_job_age_seconds", labels: { tenant: "acme" }, value: 42 });
    expect(queueMetricsFromPrometheus(samples)).toEqual({
      huseJobs: { "acme:queued": 7, "acme:running": 2 },
      oldestJobAgeSeconds: { acme: 42 },
      approvalWaiting: { acme: 1 },
      oldestApprovalAgeSeconds: { acme: 12 }
    });
  });

  it("ignores malformed metric lines and reports queue gauges", () => {
    expect(parsePrometheusMetrics("# comment\ninvalid line\ncausehound_build_info 1")).toEqual([{ name: "causehound_build_info", labels: {}, value: 1 }]);
    expect(queueMetricsFromPrometheus([])).toEqual({ huseJobs: {}, oldestJobAgeSeconds: {}, approvalWaiting: {}, oldestApprovalAgeSeconds: {} });
  });

  it("creates unique synthetic webhook payloads", () => {
    const first = createWebhookPayload("run-1", 1);
    const second = createWebhookPayload("run-1", 2);
    expect(first.id).toBe("run-1-1");
    expect(second.id).toBe("run-1-2");
    expect(first.title).toContain("run-1-1");
    expect(JSON.stringify(first)).not.toMatch(/api[_-]?key|secret|token/i);
  });

  it("builds a weighted mixed plan only from configured scenarios", () => {
    const base = { baseUrl: "http://127.0.0.1:1", durationSeconds: 1, concurrency: 1, scenario: "mixed" as const };
    const minimal = buildScenarioPlan(base, false);
    expect(minimal).toHaveLength(60);
    expect(new Set(minimal)).toEqual(new Set(["health", "ready", "pages"]));
    const full = buildScenarioPlan({ ...base, webhookSecret: "secret", metricsToken: "metrics" }, true);
    expect(new Set(full)).toEqual(new Set(["health", "ready", "pages", "webhook", "metrics", "inbox"]));
    expect(full.filter((item) => item === "webhook")).toHaveLength(30);
    expect(buildScenarioPlan({ ...base, scenario: "webhook" }, false)).toEqual(["webhook"]);
  });
});

describe("load harness against a local server", () => {
  it("runs mixed traffic, logs in for authenticated scenarios and scrapes queue metrics", async () => {
    const webhookIds = new Set<string>();
    let failing = false;
    const baseUrl = await startServer((request, response, body) => {
      if (request.url === "/api/auth/login" && request.method === "POST") {
        const payload = JSON.parse(body) as { token?: string };
        if (payload.token !== "admin-token") {
          response.writeHead(401, { "content-type": "application/json" }).end(JSON.stringify({ error: "Invalid access token." }));
          return;
        }
        response.writeHead(200, {
          "content-type": "application/json",
          "set-cookie": "causehound_session=session-token; Path=/; HttpOnly; SameSite=Lax"
        }).end(JSON.stringify({ role: "admin", subject: "inbox-admin" }));
        return;
      }
      if (request.url === "/api/health") {
        if (failing) {
          response.writeHead(500, { "content-type": "application/json" }).end(JSON.stringify({ error: "boom" }));
          return;
        }
        response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ status: "ok" }));
        return;
      }
      if (request.url === "/api/health/ready") {
        response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ status: "ready", checks: [] }));
        return;
      }
      if (request.url === "/api/metrics") {
        expect(request.headers.authorization).toBe("Bearer metrics-token");
        response.writeHead(200, { "content-type": "text/plain" }).end('causehound_huse_oldest_job_age_seconds{tenant="acme"} 42\n');
        return;
      }
      if (request.url === "/api/webhooks/incidents" && request.method === "POST") {
        const payload = JSON.parse(body) as { id: string };
        webhookIds.add(payload.id);
        response.writeHead(202, { "content-type": "application/json" }).end(JSON.stringify({ accepted: true, incidentId: payload.id }));
        return;
      }
      if (request.url === "/inbox") {
        expect(request.headers.cookie).toContain("causehound_session=session-token");
        response.writeHead(200, { "content-type": "text/html" }).end("<html><body>inbox</body></html>");
        return;
      }
      if (request.url === "/api/jobs/stream") {
        expect(request.headers.cookie).toContain("causehound_session=session-token");
        response.writeHead(200, { "content-type": "text/event-stream" });
        response.write('retry: 5000\n\nevent: jobs\ndata: {"sequence":1}\n\n');
        request.on("close", () => response.end());
        return;
      }
      if (request.url === "/" || request.url === "/login") {
        response.writeHead(200, { "content-type": "text/html" }).end("<html><body>page</body></html>");
        return;
      }
      response.writeHead(404, { "content-type": "application/json" }).end(JSON.stringify({ error: "not found" }));
    });

    const report = await runLoadTest({
      baseUrl,
      scenario: "mixed",
      concurrency: 4,
      durationSeconds: 0.4,
      warmupSeconds: 0.05,
      webhookSecret: "webhook-secret",
      metricsToken: "metrics-token",
      inboxToken: "admin-token",
      tenant: "acme",
      runId: "unit-load"
    });
    expect(report.errorRate).toBe(0);
    expect(report.totalRequests).toBeGreaterThan(0);
    expect(report.scenarios.health.requests).toBeGreaterThan(0);
    expect(report.scenarios.ready.requests).toBeGreaterThan(0);
    expect(report.scenarios.pages.requests).toBeGreaterThan(0);
    expect(report.scenarios.webhook?.requests).toBeGreaterThan(0);
    expect(report.scenarios.metrics?.requests).toBeGreaterThan(0);
    expect(report.scenarios.inbox?.requests).toBeGreaterThan(0);
    expect(webhookIds.size).toBeGreaterThanOrEqual(report.scenarios.webhook.requests);
    expect(report.queue?.oldestJobAgeSeconds).toEqual({ acme: 42 });
    expect(formatLoadReport(report)).toContain("Causehound load test");
    expect(formatLoadReport(report)).toContain("p95=");
    expect(formatLoadReport(report)).toContain("Queue:");

    const stream = await runLoadTest({
      baseUrl,
      scenario: "stream",
      concurrency: 2,
      durationSeconds: 0.3,
      warmupSeconds: 0,
      inboxToken: "admin-token",
      runId: "unit-stream"
    });
    expect(stream.scenarios.stream.requests).toBeGreaterThan(0);
    expect(stream.errors).toBe(0);

    failing = true;
    const broken = await runLoadTest({
      baseUrl,
      scenario: "health",
      concurrency: 2,
      durationSeconds: 0.2,
      warmupSeconds: 0,
      runId: "unit-broken"
    });
    expect(broken.errorRate).toBe(1);
    expect(broken.statuses["500"]).toBe(broken.totalRequests);
    await expect(loginSession(baseUrl, "wrong-token")).rejects.toThrow("Admin login failed with HTTP 401");
  });

  it("validates required scenario credentials and records network failures", async () => {
    const base = { baseUrl: "http://127.0.0.1:1", durationSeconds: 0.05, concurrency: 1, warmupSeconds: 0 };
    await expect(runLoadTest({ ...base, scenario: "inbox" })).rejects.toThrow("inbox requires --inbox-token");
    await expect(runLoadTest({ ...base, scenario: "stream" })).rejects.toThrow("stream requires --inbox-token");
    await expect(runLoadTest({ ...base, scenario: "webhook" })).rejects.toThrow("webhook requires --webhook-secret");
    await expect(runLoadTest({ ...base, scenario: "metrics" })).rejects.toThrow("metrics requires --metrics-token");
    const report = await runLoadTest({ ...base, scenario: "health", requestTimeoutMs: 500 });
    expect(report.errors).toBeGreaterThan(0);
    expect(report.statuses["network-error"]).toBe(report.totalRequests);
    expect(Object.keys(report.scenarios.health.errorMessages).join(" ")).toContain("fetch failed");
  });

  it("reports login, metrics and process-probe failures without throwing", async () => {
    await expect(loginSession("http://causehound.test", "token", async () => new Response("{}", { status: 200 }))).rejects.toThrow("did not return a causehound_session cookie");
    expect(await scrapeQueueMetrics("http://causehound.test", "token", async () => new Response("down", { status: 503 }))).toBeNull();
    expect(await scrapeQueueMetrics("http://causehound.test", "token", async () => { throw new Error("offline"); })).toBeNull();
    expect((await scrapeQueueMetrics("http://causehound.test", "token", async () => new Response('causehound_huse_oldest_job_age_seconds{tenant="acme"} 7\n', { status: 200 })))?.oldestJobAgeSeconds).toEqual({ acme: 7 });
    expect(await readProcessRssMb(999_999_999)).toBeNull();
  });

  it("records a non-OK response for a rejected stream", async () => {
    const fetchImpl = (async (input: string | URL | Request) => {
      if (String(input).endsWith("/api/auth/login")) {
        return new Response("{}", { status: 200, headers: { "set-cookie": "causehound_session=session-token; Path=/" } });
      }
      return new Response("denied", { status: 403 });
    }) as typeof fetch;
    const report = await runLoadTest({
      baseUrl: "http://causehound.test",
      scenario: "stream",
      concurrency: 1,
      durationSeconds: 0.05,
      warmupSeconds: 0,
      inboxToken: "token",
      fetchImpl
    });
    expect(report.scenarios.stream.statuses["403"]).toBe(report.totalRequests);
    expect(report.errors).toBe(report.totalRequests);
  });
});
