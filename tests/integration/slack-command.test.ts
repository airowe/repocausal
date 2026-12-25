import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { createHmac } from "node:crypto";
import { POST } from "@/app/api/integrations/slack/commands/route";
import { IncidentInbox } from "@/lib/intake/store";
import { normalizeIncident } from "@/lib/intake/normalize";
import { parseSlackIntent, slackCanApprove } from "@/lib/integrations/slack";
import { FileJobQueue } from "@/lib/jobs/durable-queue";

let root = "";
const previous = { secret: process.env.SLACK_SIGNING_SECRET, inbox: process.env.CAUSEHOUND_INBOX_DIR, tenants: process.env.CAUSEHOUND_SLACK_TEAM_TENANTS, replays: process.env.CAUSEHOUND_WEBHOOK_REPLAY_DIR };
beforeEach(async () => { root = await fs.mkdtemp(path.join(os.tmpdir(), "causehound-slack-")); process.env.SLACK_SIGNING_SECRET = "slack-secret"; process.env.CAUSEHOUND_INBOX_DIR = root; process.env.CAUSEHOUND_SLACK_TEAM_TENANTS = JSON.stringify({ T1: "acme" }); process.env.CAUSEHOUND_WEBHOOK_REPLAY_DIR = path.join(root, "replays"); });
afterEach(async () => {
  for (const [key, value] of Object.entries({ SLACK_SIGNING_SECRET: previous.secret, CAUSEHOUND_INBOX_DIR: previous.inbox, CAUSEHOUND_SLACK_TEAM_TENANTS: previous.tenants, CAUSEHOUND_WEBHOOK_REPLAY_DIR: previous.replays })) { if (value === undefined) delete process.env[key]; else process.env[key] = value; }
  await fs.rm(root, { recursive: true, force: true });
});

function commandBody(text: string): string { return new URLSearchParams({ command: "/rca", text, user_id: "U1", user_name: "ada", team_id: "T1", channel_id: "C1", channel_name: "incidents", response_url: "https://hooks.slack.example/1" }).toString(); }
function sign(body: string, timestamp: number): Headers { return new Headers({ "content-type": "application/x-www-form-urlencoded", "x-slack-request-timestamp": String(timestamp), "x-slack-signature": `v0=${createHmac("sha256", "slack-secret").update(`v0:${timestamp}:${body}`).digest("hex")}` }); }

describe("Slack RCA command", () => {
  it("verifies, maps the tenant and creates an inbox incident", async () => {
    const body = commandBody("Checkout crashes on rotate repo:acme/shop service:checkout severity:critical");
    const timestamp = Math.floor(Date.now() / 1000);
    const response = await POST(new Request("http://localhost/api/integrations/slack/commands", { method: "POST", headers: sign(body, timestamp), body }));
    expect(response.status).toBe(200);
    const payload = await response.json() as { text: string };
    expect(payload.text).toContain("Checkout crashes");
    const incidents = await new IncidentInbox(root).list(10, { tenant: "acme" });
    expect(incidents).toHaveLength(1);
    expect(incidents[0]).toMatchObject({ repositoryHint: "acme/shop", service: "checkout", tenant: "acme", severity: "critical" });
  });

  it("rejects an unmapped Slack workspace when a team map is configured", async () => {
    const body = new URLSearchParams({ command: "/rca", text: "crash", user_id: "U1", user_name: "ada", team_id: "T9", channel_id: "C1", channel_name: "incidents", response_url: "https://hooks.slack.example/1" }).toString();
    const timestamp = Math.floor(Date.now() / 1000);
    const response = await POST(new Request("http://localhost/api/integrations/slack/commands", { method: "POST", headers: sign(body, timestamp), body }));
    expect(response.status).toBe(403);
    expect(await new IncidentInbox(root).list(10)).toHaveLength(0);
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
    expect(parseSlackIntent("ack incident-123 owner@example.com")).toEqual({ kind: "ack", incidentId: "incident-123", assignee: "owner@example.com" });
    expect(parseSlackIntent("escalate incident-123 db-oncall connection pool exhausted")).toEqual({ kind: "escalate", incidentId: "incident-123", target: "db-oncall", reason: "connection pool exhausted" });
    expect(parseSlackIntent("note incident-123 checked the cache path")).toEqual({ kind: "note", incidentId: "incident-123", note: "checked the cache path" });
    expect(parseSlackIntent("severity incident-123 critical")).toEqual({ kind: "severity", incidentId: "incident-123", severity: "critical" });
    expect(parseSlackIntent("open incident-123")).toEqual({ kind: "open", incidentId: "incident-123" });
    expect(parseSlackIntent("tag incident-123 team=platform")).toEqual({ kind: "tag", incidentId: "incident-123", key: "team", value: "platform" });
    expect(parseSlackIntent("untag incident-123 team")).toEqual({ kind: "untag", incidentId: "incident-123", key: "team" });
    expect(slackCanApprove("U1", "U1,U2")).toBe(true);
    expect(slackCanApprove("U3", "U1,U2")).toBe(false);
    expect(slackCanApprove("U1", undefined)).toBe(false);
  });

  it("acknowledges and escalates incidents through Slack with the approver allowlist", async () => {
    const previousApprovers = process.env.CAUSEHOUND_SLACK_APPROVER_IDS;
    process.env.CAUSEHOUND_SLACK_APPROVER_IDS = "U1";
    try {
      const incident = await new IncidentInbox(root).ingest(normalizeIncident("generic", { id: "slack-lifecycle", title: "Slack lifecycle incident" }), {}, "acme");
      const timestamp = Math.floor(Date.now() / 1000);
      const ackBody = commandBody(`ack ${incident.id} alice@example.com`);
      const ack = await POST(new Request("http://localhost/api/integrations/slack/commands", { method: "POST", headers: sign(ackBody, timestamp), body: ackBody }));
      expect(ack.status).toBe(200);
      expect((await ack.json() as { text: string }).text).toContain("acknowledged");
      expect(await new IncidentInbox(root).get(incident.id, "acme")).toMatchObject({ status: "investigating", acknowledgedBy: "slack:ada", assignee: "alice@example.com" });

      const escalateBody = commandBody(`escalate ${incident.id} db-oncall connection pool exhausted`);
      const escalated = await POST(new Request("http://localhost/api/integrations/slack/commands", { method: "POST", headers: sign(escalateBody, timestamp), body: escalateBody }));
      expect(escalated.status).toBe(200);
      expect((await escalated.json() as { text: string }).text).toContain("escalated to db-oncall");
      expect((await new IncidentInbox(root).get(incident.id, "acme"))?.escalations[0]).toMatchObject({ target: "db-oncall", reason: "connection pool exhausted" });

      const unauthorizedBody = commandBody(`ack ${incident.id}`).replace("user_id=U1", "user_id=U2");
      const unauthorized = await POST(new Request("http://localhost/api/integrations/slack/commands", { method: "POST", headers: sign(unauthorizedBody, timestamp), body: unauthorizedBody }));
      expect(unauthorized.status).toBe(403);
    } finally {
      if (previousApprovers === undefined) delete process.env.CAUSEHOUND_SLACK_APPROVER_IDS; else process.env.CAUSEHOUND_SLACK_APPROVER_IDS = previousApprovers;
    }
  });
  it("executes Huse control, job, collaboration and status intents", async () => {
    const previousEnv = {
      approvers: process.env.CAUSEHOUND_SLACK_APPROVER_IDS,
      jobs: process.env.CAUSEHOUND_JOB_DIR,
      control: process.env.CAUSEHOUND_JOB_CONTROL_FILE
    };
    process.env.CAUSEHOUND_SLACK_APPROVER_IDS = "U1";
    process.env.CAUSEHOUND_JOB_DIR = path.join(root, "jobs");
    process.env.CAUSEHOUND_JOB_CONTROL_FILE = path.join(root, "jobs", "control.json");
    try {
      const inbox = new IncidentInbox(root);
      const incident = await inbox.ingest(normalizeIncident("generic", { id: "slack-intents", title: "Slack intent incident" }), {}, "acme");
      const queue = new FileJobQueue(process.env.CAUSEHOUND_JOB_DIR);
      await queue.enqueue({ type: "incident-commander", tenant: "acme", payload: { tenant: "acme", incidentId: incident.id, stage: "awaiting-approval", data: {} } });
      const run = async (text: string) => {
        const body = commandBody(text);
        const response = await POST(new Request("http://localhost/api/integrations/slack/commands", {
          method: "POST",
          headers: sign(body, Math.floor(Date.now() / 1000)),
          body
        }));
        return { status: response.status, payload: await response.json() as { text: string } };
      };

      expect((await run("help")).payload.text).toContain("Causehound commands");
      expect((await run(`open ${incident.id}`)).payload.text).toContain(`/inbox?incident=${incident.id}`);
      expect((await run(`status ${incident.id}`)).payload.text).toContain("queued");

      expect((await run(`severity ${incident.id} high`)).status).toBe(200);
      expect((await run(`note ${incident.id} Checked the cache path`)).status).toBe(200);
      expect((await run(`assign ${incident.id} owner@example.com`)).status).toBe(200);
      expect((await run(`tag ${incident.id} team=platform`)).status).toBe(200);
      expect((await run(`untag ${incident.id} team`)).status).toBe(200);
      expect((await inbox.get(incident.id, "acme"))).toMatchObject({ severity: "high", assignee: "owner@example.com" });

      expect((await run("pause")).payload.text).toContain("paused");
      expect((await run("queue")).payload.text).toContain("paused");
      expect((await run("resume")).payload.text).toContain("accepting");
      expect((await run(`approve ${incident.id}`)).payload.text).toContain("Approved");
      expect((await run(`cancel ${incident.id}`)).payload.text).toContain("Cancelled");
      expect((await run(`retry ${incident.id}`)).payload.text).toContain("Huse retry");
    } finally {
      for (const [key, value] of Object.entries({
        CAUSEHOUND_SLACK_APPROVER_IDS: previousEnv.approvers,
        CAUSEHOUND_JOB_DIR: previousEnv.jobs,
        CAUSEHOUND_JOB_CONTROL_FILE: previousEnv.control
      })) {
        if (value === undefined) delete process.env[key]; else process.env[key] = value;
      }
    }
  });

});
