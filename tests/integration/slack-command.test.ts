import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { createHmac } from "node:crypto";
import { POST } from "@/app/api/integrations/slack/commands/route";
import { IncidentInbox } from "@/lib/intake/store";
import { parseSlackIntent, slackCanApprove } from "@/lib/integrations/slack";

let root = "";
const previous = { secret: process.env.SLACK_SIGNING_SECRET, inbox: process.env.REPOCAUSAL_INBOX_DIR, tenants: process.env.REPOCAUSAL_SLACK_TEAM_TENANTS, replays: process.env.REPOCAUSAL_WEBHOOK_REPLAY_DIR };
beforeEach(async () => { root = await fs.mkdtemp(path.join(os.tmpdir(), "repocausal-slack-")); process.env.SLACK_SIGNING_SECRET = "slack-secret"; process.env.REPOCAUSAL_INBOX_DIR = root; process.env.REPOCAUSAL_SLACK_TEAM_TENANTS = JSON.stringify({ T1: "acme" }); process.env.REPOCAUSAL_WEBHOOK_REPLAY_DIR = path.join(root, "replays"); });
afterEach(async () => {
  for (const [key, value] of Object.entries({ SLACK_SIGNING_SECRET: previous.secret, REPOCAUSAL_INBOX_DIR: previous.inbox, REPOCAUSAL_SLACK_TEAM_TENANTS: previous.tenants, REPOCAUSAL_WEBHOOK_REPLAY_DIR: previous.replays })) { if (value === undefined) delete process.env[key]; else process.env[key] = value; }
  await fs.rm(root, { recursive: true, force: true });
});

function commandBody(text: string): string { return new URLSearchParams({ command: "/rca", text, user_id: "U1", user_name: "ada", team_id: "T1", channel_id: "C1", channel_name: "incidents", response_url: "https://hooks.slack.example/1" }).toString(); }
function sign(body: string, timestamp: number): Headers { return new Headers({ "content-type": "application/x-www-form-urlencoded", "x-slack-request-timestamp": String(timestamp), "x-slack-signature": `v0=${createHmac("sha256", "slack-secret").update(`v0:${timestamp}:${body}`).digest("hex")}` }); }

describe("Slack RCA command", () => {
  it("verifies, maps the tenant and creates an inbox incident", async () => {
    const body = commandBody("Checkout crashes on rotate repo:mobile/checkout service:checkout severity:critical");
    const timestamp = Math.floor(Date.now() / 1000);
    const response = await POST(new Request("http://localhost/api/integrations/slack/commands", { method: "POST", headers: sign(body, timestamp), body }));
    expect(response.status).toBe(200);
    const payload = await response.json() as { text: string };
    expect(payload.text).toContain("Checkout crashes");
    const incidents = await new IncidentInbox(root).list(10, { tenant: "acme" });
    expect(incidents).toHaveLength(1);
    expect(incidents[0]).toMatchObject({ repositoryHint: "mobile/checkout", service: "checkout", tenant: "acme", severity: "critical" });
  });

  it("rejects an invalid signature", async () => {
    const body = commandBody("crash");
    const response = await POST(new Request("http://localhost/api/integrations/slack/commands", { method: "POST", headers: new Headers({ "content-type": "application/x-www-form-urlencoded", "x-slack-request-timestamp": String(Math.floor(Date.now() / 1000)), "x-slack-signature": "v0=bad" }), body }));
    expect(response.status).toBe(401);
  });

  it("ignores an exact replayed Slack delivery", async () => {
    const body = commandBody("Checkout crashes on rotate repo:mobile/checkout service:checkout severity:critical");
    const timestamp = Math.floor(Date.now() / 1000);
    const headers = sign(body, timestamp);
    const first = await POST(new Request("http://localhost/api/integrations/slack/commands", { method: "POST", headers, body }));
    const replay = await POST(new Request("http://localhost/api/integrations/slack/commands", { method: "POST", headers: sign(body, timestamp), body }));
    expect(first.status).toBe(200);
    expect(replay.status).toBe(200);
    expect((await replay.json() as { text: string }).text).toContain("Duplicate Slack command delivery ignored");
    expect(await new IncidentInbox(root).list(10, { tenant: "acme" })).toHaveLength(1);
  });

  it("parses Huse approval and status intents without treating them as intake", () => {
    expect(parseSlackIntent("approve incident-123")).toEqual({ kind: "approve", incidentId: "incident-123" });
    expect(parseSlackIntent("status incident-123")).toEqual({ kind: "status", incidentId: "incident-123" });
    expect(parseSlackIntent("checkout crashes")).toEqual({ kind: "intake", text: "checkout crashes" });
    expect(parseSlackIntent("help")).toEqual({ kind: "help" });
    expect(parseSlackIntent("pause")).toEqual({ kind: "pause" });
    expect(parseSlackIntent("resume")).toEqual({ kind: "resume" });
    expect(parseSlackIntent("queue")).toEqual({ kind: "queue" });
    expect(parseSlackIntent("cancel incident-123")).toEqual({ kind: "cancel", incidentId: "incident-123" });
    expect(parseSlackIntent("retry incident-123")).toEqual({ kind: "retry", incidentId: "incident-123" });
    expect(parseSlackIntent("assign incident-123 owner@example.com")).toEqual({ kind: "assign", incidentId: "incident-123", assignee: "owner@example.com" });
    expect(parseSlackIntent("note incident-123 checked the cache path")).toEqual({ kind: "note", incidentId: "incident-123", note: "checked the cache path" });
    expect(parseSlackIntent("severity incident-123 critical")).toEqual({ kind: "severity", incidentId: "incident-123", severity: "critical" });
    expect(parseSlackIntent("open incident-123")).toEqual({ kind: "open", incidentId: "incident-123" });
    expect(parseSlackIntent("tag incident-123 team=platform")).toEqual({ kind: "tag", incidentId: "incident-123", key: "team", value: "platform" });
    expect(parseSlackIntent("untag incident-123 team")).toEqual({ kind: "untag", incidentId: "incident-123", key: "team" });
    expect(slackCanApprove("U1", "U1,U2")).toBe(true);
    expect(slackCanApprove("U3", "U1,U2")).toBe(false);
    expect(slackCanApprove("U1", undefined)).toBe(false);
  });
});
