import { describe, expect, it, vi } from "vitest";
import { dispatchNotifications, PagerDutySink, sinksFromEnvironment, SlackSink, TeamsSink } from "@/lib/notifications/sinks";

const incident = { id: "abc", title: "Checkout crash", description: "A crash occurred", severity: "high" as const, source: "crashlytics" as const, service: "checkout", repositoryHint: "mobile/checkout", inboxUrl: "/inbox?incident=abc" };

describe("notification sinks", () => {
  it("posts a Slack message and returns a bounded result", async () => {
    const fetchImpl = vi.fn(async () => new Response("ok", { status: 200 })) as unknown as typeof fetch;
    const result = await new SlackSink("https://hooks.example/slack", fetchImpl).send(incident);
    expect(result).toEqual({ sink: "slack", ok: true, status: 200, error: null });
    const [url, init] = (fetchImpl as unknown as { mock: { calls: Array<[string, RequestInit]> } }).mock.calls[0];
    expect(url).toBe("https://hooks.example/slack");
    expect(JSON.parse(String(init.body)).text).toContain("Checkout crash");
  });

  it("formats PagerDuty Events API v2 payloads with a stable dedupe key", async () => {
    const fetchImpl = vi.fn(async () => new Response("", { status: 202 })) as unknown as typeof fetch;
    await new PagerDutySink("routing-key", fetchImpl).send(incident);
    const body = JSON.parse(String((fetchImpl as unknown as { mock: { calls: Array<[string, RequestInit]> } }).mock.calls[0][1].body));
    expect(body.event_action).toBe("trigger");
    expect(body.dedup_key).toBe("repocausal-abc");
    expect(body.payload.custom_details.repository).toBe("mobile/checkout");
  });

  it("retries a rate-limited sink with Retry-After", async () => {
    let calls = 0;
    const fetchImpl = vi.fn(async () => { calls += 1; return calls === 1 ? new Response("slow down", { status: 429, headers: { "Retry-After": "0" } }) : new Response("ok", { status: 200 }); }) as unknown as typeof fetch;
    const result = await new SlackSink("https://hooks.example/slack", fetchImpl).send(incident);
    expect(result).toMatchObject({ ok: true, status: 200 });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("retries a transient server failure", async () => {
    process.env.REPOCAUSAL_NOTIFICATION_RETRY_BASE_MS = "0";
    let calls = 0;
    const fetchImpl = vi.fn(async () => { calls += 1; return calls === 1 ? new Response("temporary", { status: 503 }) : new Response("ok", { status: 200 }); }) as unknown as typeof fetch;
    try {
      expect((await new TeamsSink("https://teams.example/webhook", fetchImpl).send(incident)).ok).toBe(true);
      expect(fetchImpl).toHaveBeenCalledTimes(2);
    } finally { delete process.env.REPOCAUSAL_NOTIFICATION_RETRY_BASE_MS; }
  });

  it("does not hide provider failures", async () => {
    const fetchImpl = vi.fn(async () => new Response("bad webhook", { status: 400 })) as unknown as typeof fetch;
    const result = await new TeamsSink("https://teams.example/webhook", fetchImpl).send(incident);
    expect(result.ok).toBe(false);
    expect(result.status).toBe(400);
    expect(result.error).toContain("bad webhook");
  });

  it("dispatches to every configured sink in parallel", async () => {
    const fetchImpl = vi.fn(async () => new Response("", { status: 200 })) as unknown as typeof fetch;
    const results = await dispatchNotifications(incident, [new SlackSink("https://hooks.example/slack", fetchImpl), new TeamsSink("https://teams.example/webhook", fetchImpl)]);
    expect(results.map((item) => item.sink)).toEqual(["slack", "teams"]);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("rejects insecure external webhook URLs", () => {
    expect(() => new SlackSink("http://evil.example/hook")).toThrow("HTTPS");
  });

  it("allows localhost HTTP for local sinks but still requires HTTPS remotely", async () => {
    const fetchImpl = vi.fn(async () => new Response("ok", { status: 200 })) as unknown as typeof fetch;
    expect((await new SlackSink("http://127.0.0.1:3000/hook", fetchImpl).send(incident)).ok).toBe(true);
    expect(() => new SlackSink("http://localhost.evil.example/hook")).toThrow("HTTPS");
  });

  it("returns structured failures for missing PagerDuty credentials, network errors and exhausted retries", async () => {
    expect(await new PagerDutySink("").send(incident)).toMatchObject({ sink: "pagerduty", ok: false, status: null, error: "PagerDuty routing key is missing" });
    const networkFailure = vi.fn(async () => { throw new Error("dns failed"); }) as unknown as typeof fetch;
    expect(await new SlackSink("https://hooks.example/slack", networkFailure).send(incident)).toMatchObject({ sink: "slack", ok: false, status: null, error: "dns failed" });

    process.env.REPOCAUSAL_NOTIFICATION_RETRY_BASE_MS = "0";
    try {
      const retrying = vi.fn(async () => new Response("still unavailable", { status: 503 })) as unknown as typeof fetch;
      expect(await new TeamsSink("https://teams.example/webhook", retrying).send(incident)).toMatchObject({ sink: "teams", ok: false, status: 503, error: "still unavailable" });
      expect(retrying).toHaveBeenCalledTimes(3);
    } finally { delete process.env.REPOCAUSAL_NOTIFICATION_RETRY_BASE_MS; }
  });

  it("builds configured sinks and suppresses every sink in air-gapped mode", async () => {
    const previous = { slack: process.env.REPOCAUSAL_SLACK_WEBHOOK_URL, teams: process.env.REPOCAUSAL_TEAMS_WEBHOOK_URL, pagerduty: process.env.REPOCAUSAL_PAGERDUTY_ROUTING_KEY, air: process.env.REPOCAUSAL_AIR_GAPPED };
    process.env.REPOCAUSAL_SLACK_WEBHOOK_URL = "https://hooks.example/slack";
    process.env.REPOCAUSAL_TEAMS_WEBHOOK_URL = "https://hooks.example/teams";
    process.env.REPOCAUSAL_PAGERDUTY_ROUTING_KEY = "routing-key";
    try {
      delete process.env.REPOCAUSAL_AIR_GAPPED;
      expect(sinksFromEnvironment().map((sink) => sink.id)).toEqual(["slack", "teams", "pagerduty"]);
      process.env.REPOCAUSAL_AIR_GAPPED = "1";
      expect(sinksFromEnvironment()).toEqual([]);
    } finally {
      for (const [name, value] of Object.entries({ REPOCAUSAL_SLACK_WEBHOOK_URL: previous.slack, REPOCAUSAL_TEAMS_WEBHOOK_URL: previous.teams, REPOCAUSAL_PAGERDUTY_ROUTING_KEY: previous.pagerduty, REPOCAUSAL_AIR_GAPPED: previous.air })) {
        if (value === undefined) delete process.env[name]; else process.env[name] = value;
      }
    }
  });
});
