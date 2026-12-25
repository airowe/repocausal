import { createHmac, timingSafeEqual } from "node:crypto";
import { normalizeIncident } from "@/lib/intake/normalize";
import type { IncidentSignal } from "@/lib/intake/types";
import { authSettings, webhookSettings } from "@/lib/runtime/settings";

export interface SlackCommand { command: string; text: string; userId: string; userName: string; teamId: string; channelId: string; channelName: string; responseUrl: string }
export type SlackVerification = { ok: true } | { ok: false; status: number; error: string };

export function verifySlackSignature(headers: Headers, rawBody: string, now = Date.now()): SlackVerification {
  const secret = webhookSettings().slackSigningSecret;
  if (!secret) return { ok: false, status: 503, error: "Slack signing secret is not configured." };
  const timestamp = headers.get("x-slack-request-timestamp");
  const provided = headers.get("x-slack-signature");
  if (!timestamp || !provided) return { ok: false, status: 401, error: "Missing Slack signature headers." };
  if (!/^\d+$/.test(timestamp) || Math.abs(now / 1000 - Number(timestamp)) > 300) return { ok: false, status: 401, error: "Slack request timestamp is stale." };
  const expected = `v0=${createHmac("sha256", secret).update(`v0:${timestamp}:${rawBody}`).digest("hex")}`;
  const left = Buffer.from(expected);
  const right = Buffer.from(provided);
  return left.length === right.length && timingSafeEqual(left, right) ? { ok: true } : { ok: false, status: 401, error: "Invalid Slack signature." };
}

export function parseSlackCommand(rawBody: string): SlackCommand {
  const form = new URLSearchParams(rawBody);
  return { command: form.get("command") ?? "", text: form.get("text") ?? "", userId: form.get("user_id") ?? "", userName: form.get("user_name") ?? "", teamId: form.get("team_id") ?? "", channelId: form.get("channel_id") ?? "", channelName: form.get("channel_name") ?? "", responseUrl: form.get("response_url") ?? "" };
}

export function tenantForSlackTeam(teamId: string): string | null {
  const raw = webhookSettings().slackTeamTenants?.trim();
  if (!raw) return authSettings().tenant;
  const map = JSON.parse(raw) as Record<string, unknown>;
  if (Object.keys(map).length === 0) return authSettings().tenant;
  const mapped = map[teamId];
  return typeof mapped === "string" && mapped.trim() ? mapped : null;
}

export function incidentFromSlack(command: SlackCommand): IncidentSignal {
  const text = command.text.trim();
  if (!text) throw new Error("Usage: /rca <bug report> [repo:owner/name] [service:name]");
  const repository = /(?:repo|repository):(\S+)/i.exec(text)?.[1] ?? null;
  const service = /service:(\S+)/i.exec(text)?.[1] ?? null;
  const severityHint = /severity:(critical|high|medium|low|info)/i.exec(text)?.[1]?.toLowerCase() as "critical" | "high" | "medium" | "low" | "info" | undefined;
  const cleaned = text.replace(/(?:repo|repository|service|severity):\S+/gi, "").replace(/\s+/g, " ").trim();
  return normalizeIncident("generic", {
    id: `slack-${command.teamId}-${command.channelId}-${command.userId}-${Date.now()}`,
    title: cleaned.split("\n")[0]?.slice(0, 160) || "Slack RCA request",
    description: cleaned,
    severity: severityHint ?? "medium",
    service,
    repository,
    tags: { slack_team: command.teamId, slack_channel: command.channelName, slack_user: command.userName }
  });
}

export function slackAcknowledgement(input: { incidentId: string; title: string; tenant: string; url: string }) {
  return {
    response_type: "ephemeral",
    text: `RCA queued: ${input.title}`,
    blocks: [
      { type: "section", text: { type: "mrkdwn", text: `*RCA queued*\n${input.title}` } },
      { type: "context", elements: [{ type: "mrkdwn", text: `Tenant *${input.tenant}* · Incident \`${input.incidentId}\`` }] },
      { type: "actions", elements: [{ type: "button", text: { type: "plain_text", text: "Open in Causehound" }, url: input.url }] }
    ]
  };
}

export type SlackIntent =
  | { kind: "intake"; text: string }
  | { kind: "approve"; incidentId: string }
  | { kind: "status"; incidentId: string }
  | { kind: "help" }
  | { kind: "pause" }
  | { kind: "resume" }
  | { kind: "queue" }
  | { kind: "cancel"; incidentId: string }
  | { kind: "retry"; incidentId: string }
  | { kind: "assign"; incidentId: string; assignee: string }
  | { kind: "ack"; incidentId: string; assignee?: string }
  | { kind: "escalate"; incidentId: string; target?: string; reason?: string }
  | { kind: "note"; incidentId: string; note: string }
  | { kind: "open"; incidentId: string }
  | { kind: "severity"; incidentId: string; severity: "critical" | "high" | "medium" | "low" | "info" }
  | { kind: "tag"; incidentId: string; key: string; value: string }
  | { kind: "untag"; incidentId: string; key: string };

export function parseSlackIntent(text: string): SlackIntent {
  const value = text.trim();
  const approve = /^approve\s+([A-Za-z0-9._-]+)$/i.exec(value);
  if (approve) return { kind: "approve", incidentId: approve[1] };
  const status = /^status\s+([A-Za-z0-9._-]+)$/i.exec(value);
  if (status) return { kind: "status", incidentId: status[1] };
  if (/^help$/i.test(value)) return { kind: "help" };
  if (/^pause$/i.test(value)) return { kind: "pause" };
  if (/^resume$/i.test(value)) return { kind: "resume" };
  if (/^queue$/i.test(value)) return { kind: "queue" };
  const cancel = /^cancel\s+([A-Za-z0-9._-]+)$/i.exec(value);
  if (cancel) return { kind: "cancel", incidentId: cancel[1] };
  const retry = /^retry\s+([A-Za-z0-9._-]+)$/i.exec(value);
  if (retry) return { kind: "retry", incidentId: retry[1] };
  const assign = /^assign\s+([A-Za-z0-9._-]+)\s+(\S+)$/i.exec(value);
  if (assign) return { kind: "assign", incidentId: assign[1], assignee: assign[2] };
  const ack = /^ack\s+([A-Za-z0-9._-]+)(?:\s+(\S+))?$/i.exec(value);
  if (ack) return { kind: "ack", incidentId: ack[1], ...(ack[2] ? { assignee: ack[2] } : {}) };
  const escalate = /^escalate\s+([A-Za-z0-9._-]+)(?:\s+(\S+))?(?:\s+([\s\S]+))?$/i.exec(value);
  if (escalate) return { kind: "escalate", incidentId: escalate[1], ...(escalate[2] ? { target: escalate[2] } : {}), ...(escalate[3] ? { reason: escalate[3].trim() } : {}) };
  const note = /^note\s+([A-Za-z0-9._-]+)\s+([\s\S]+)$/i.exec(value);
  if (note) return { kind: "note", incidentId: note[1], note: note[2].trim() };
  const open = /^open\s+([A-Za-z0-9._-]+)$/i.exec(value);
  if (open) return { kind: "open", incidentId: open[1] };
  const severity = /^severity\s+([A-Za-z0-9._-]+)\s+(critical|high|medium|low|info)$/i.exec(value);
  if (severity) return { kind: "severity", incidentId: severity[1], severity: severity[2].toLowerCase() as "critical" | "high" | "medium" | "low" | "info" };
  const tag = /^tag\s+([A-Za-z0-9._-]+)\s+([^=\s]+)=(\S+)$/i.exec(value);
  if (tag) return { kind: "tag", incidentId: tag[1], key: tag[2], value: tag[3] };
  const untag = /^untag\s+([A-Za-z0-9._-]+)\s+(\S+)$/i.exec(value);
  if (untag) return { kind: "untag", incidentId: untag[1], key: untag[2] };
  return { kind: "intake", text: value };
}

export function slackCanApprove(userId: string, allowlist = webhookSettings().slackApproverIds): boolean {
  return Boolean(userId && allowlist?.split(",").map((item) => item.trim()).filter(Boolean).includes(userId));
}
