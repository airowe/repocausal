import type { IncidentSeverity, IncidentSource } from "@/lib/intake/types";
import { isAirGapped } from "@/lib/runtime/policy";

export interface NotificationIncident {
  id: string;
  title: string;
  description: string;
  severity: IncidentSeverity;
  source: IncidentSource;
  service: string | null;
  repositoryHint: string | null;
  inboxUrl?: string;
}

export interface NotificationResult {
  sink: string;
  ok: boolean;
  status: number | null;
  error: string | null;
}

export interface NotificationSink {
  id: string;
  send(incident: NotificationIncident): Promise<NotificationResult>;
}

type Fetch = typeof fetch;

export class SlackSink implements NotificationSink {
  id = "slack";
  private readonly url: string;
  constructor(url: string, private readonly fetchImpl: Fetch = fetch) { this.url = validateWebhookUrl(url); }
  async send(incident: NotificationIncident): Promise<NotificationResult> {
    return postJson(this.id, this.url, { text: formatText(incident) }, this.fetchImpl);
  }
}

export class TeamsSink implements NotificationSink {
  id = "teams";
  private readonly url: string;
  constructor(url: string, private readonly fetchImpl: Fetch = fetch) { this.url = validateWebhookUrl(url); }
  async send(incident: NotificationIncident): Promise<NotificationResult> {
    return postJson(this.id, this.url, { text: formatText(incident) }, this.fetchImpl);
  }
}

export class PagerDutySink implements NotificationSink {
  id = "pagerduty";
  constructor(private readonly routingKey: string, private readonly fetchImpl: Fetch = fetch) {}
  async send(incident: NotificationIncident): Promise<NotificationResult> {
    if (!this.routingKey) return { sink: this.id, ok: false, status: null, error: "PagerDuty routing key is missing" };
    return postJson(this.id, "https://events.pagerduty.com/v2/enqueue", {
      routing_key: this.routingKey,
      event_action: "trigger",
      dedup_key: `causehound-${incident.id}`,
      payload: {
        summary: `[${incident.severity}] ${incident.title}`,
        source: incident.service ?? incident.source,
        severity: incident.severity === "critical" ? "critical" : incident.severity === "high" ? "error" : incident.severity === "medium" ? "warning" : "info",
        custom_details: {
          incident_id: incident.id,
          source: incident.source,
          repository: incident.repositoryHint,
          description: incident.description.slice(0, 2_000),
          inbox_url: incident.inboxUrl
        }
      }
    }, this.fetchImpl);
  }
}

export function sinksFromEnvironment(fetchImpl: Fetch = fetch): NotificationSink[] {
  if (isAirGapped()) return [];
  const sinks: NotificationSink[] = [];
  if (process.env.CAUSEHOUND_SLACK_WEBHOOK_URL) sinks.push(new SlackSink(process.env.CAUSEHOUND_SLACK_WEBHOOK_URL, fetchImpl));
  if (process.env.CAUSEHOUND_TEAMS_WEBHOOK_URL) sinks.push(new TeamsSink(process.env.CAUSEHOUND_TEAMS_WEBHOOK_URL, fetchImpl));
  if (process.env.CAUSEHOUND_PAGERDUTY_ROUTING_KEY) sinks.push(new PagerDutySink(process.env.CAUSEHOUND_PAGERDUTY_ROUTING_KEY, fetchImpl));
  return sinks;
}

export async function dispatchNotifications(incident: NotificationIncident, sinks: NotificationSink[]): Promise<NotificationResult[]> {
  return Promise.all(sinks.map((sink) => sink.send(incident)));
}

function formatText(incident: NotificationIncident): string {
  return [
    `[${incident.severity.toUpperCase()}] ${incident.title}`,
    `${incident.source} · ${incident.service ?? "unknown service"} · ${incident.repositoryHint ?? "unmapped repository"}`,
    incident.description.slice(0, 500),
    incident.inboxUrl
  ].filter(Boolean).join("\n");
}

function validateWebhookUrl(value: string): string {
  const url = new URL(value);
  const local = ["localhost", "127.0.0.1"].includes(url.hostname);
  if (url.protocol !== "https:" && !(local && url.protocol === "http:")) throw new Error("Notification webhook must use HTTPS");
  return url.toString();
}

async function postJson(sink: string, url: string, body: unknown, fetchImpl: Fetch): Promise<NotificationResult> {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const response = await fetchImpl(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(10_000)
      });
      const text = (await response.text()).slice(0, 500);
      if ((response.status === 429 || response.status >= 500) && attempt < 2) {
        const retryAfter = response.headers.get("retry-after");
        const base = Number(process.env.CAUSEHOUND_NOTIFICATION_RETRY_BASE_MS ?? 250);
        const delay = retryAfter !== null ? Number(retryAfter) * 1_000 : base * 2 ** attempt;
        await new Promise((resolve) => setTimeout(resolve, Math.min(5_000, Math.max(0, delay))));
        continue;
      }
      return { sink, ok: response.ok, status: response.status, error: response.ok ? null : text || `HTTP ${response.status}` };
    } catch (error) {
      return { sink, ok: false, status: null, error: error instanceof Error ? error.message : "notification failed" };
    }
  }
  return { sink, ok: false, status: 429, error: "rate limit retries exhausted" };
}
