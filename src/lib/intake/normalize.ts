import { redactSecrets } from "@/lib/ingestion/redact";
import {
  IncidentSeveritySchema,
  IncidentSourceSchema,
  type IncidentSeverity,
  type IncidentSignal,
  type IncidentSource,
  type MobilePlatform
} from "./types";

type UnknownRecord = Record<string, unknown>;

export function normalizeIncident(sourceHint: string | null | undefined, payload: unknown): IncidentSignal {
  const body = record(payload);
  const source = detectSource(body, sourceHint);
  const common = {
    source,
    externalId: clean(text(first(body, [
      "externalId", "id", "event_id", "eventId", "incident_id", "incidentId", "alert_id", "alertId", "issue.id", "issue.number", "data.issue.id"
    ]))) || "unknown",
    severity: normalizeSeverity(text(first(body, ["severity", "level", "priority", "alert_type", "data.issue.level", "event.payload.severity", "issue.severity"]))),
    service: cleanNullable(text(first(body, ["service", "source", "project.slug", "project.name", "event.payload.source", "resource.service.name", "repository.full_name"]))),
    repositoryHint: cleanNullable(text(first(body, ["repository", "repositoryHint", "repository.full_name", "repo", "project.slug", "app.bundle_id", "bundle_id"]))),
    environment: cleanNullable(text(first(body, ["environment", "env", "deployment.environment", "event.environment", "release.environment"]))),
    release: cleanNullable(text(first(body, ["release", "version", "app.version", "app_version", "event.release"]))),
    platform: normalizePlatform(text(first(body, ["platform", "device.platform", "event.platform", "context.device.os.name", "app.platform"]))),
    fingerprint: cleanNullable(text(first(body, ["fingerprint", "grouping_key", "issue.fingerprint", "event.fingerprint", "crash.fingerprint"]))),
    occurredAt: cleanNullable(text(first(body, ["occurredAt", "occurred_at", "timestamp", "event.timestamp", "time", "created_at", "issue.first_seen"]))),
    links: collectLinks(body)
  };

  if (source === "sentry") return sentry(body, common);
  if (source === "datadog") return datadog(body, common);
  if (source === "pagerduty") return pagerduty(body, common);
  if (source === "github") return github(body, common);
  if (source === "opentelemetry") return opentelemetry(body, common);
  if (source === "crashlytics" || source === "bugsnag") return mobileCrash(body, common);
  return generic(body, common);
}

export function detectSource(body: UnknownRecord, hint?: string | null): IncidentSource {
  const hinted = IncidentSourceSchema.safeParse(hint);
  if (hinted.success) return hinted.data;
  if (first(body, ["event.payload.summary", "messages.0"])) return "pagerduty";
  if (first(body, ["data.issue.title", "data.event.exception"]) || body.project) return "sentry";
  if (first(body, ["alert_type", "alert_id"]) || first(body, ["monitor.name"])) return "datadog";
  if (first(body, ["issue.number"]) && first(body, ["repository.full_name"])) return "github";
  if (body.resourceLogs || body.resourceMetrics) return "opentelemetry";
  if (first(body, ["crash.stack_trace", "exception.stacktrace", "stack_trace"]) && first(body, ["platform", "app.bundle_id", "device"])) return "crashlytics";
  if (first(body, ["events.0.exceptions.0"])) return "bugsnag";
  return "generic";
}

interface Common {
  source: IncidentSource;
  externalId: string;
  severity: IncidentSeverity;
  service: string | null;
  repositoryHint: string | null;
  environment: string | null;
  release: string | null;
  platform: MobilePlatform;
  fingerprint: string | null;
  occurredAt: string | null;
  links: Array<{ label: string; url: string }>;
}

function sentry(body: UnknownRecord, common: Common): IncidentSignal {
  const frames = array(first(body, ["data.event.exception.values.0.stacktrace.frames", "data.issue.event.exception.values.0.stacktrace.frames"]));
  const stackTrace = frames
    .slice(-30)
    .map((frame, index) => {
      const item = record(frame);
      const fn = text(first(item, ["function", "module"])) || `<frame ${index}>`;
      const file = text(first(item, ["filename", "abs_path"])) || "unknown";
      const line = text(first(item, ["lineno"]));
      return `at ${fn} (${file}${line ? `:${line}` : ""})`;
    })
    .join("\n");
  const title = text(first(body, ["data.issue.title", "data.event.title", "message"])) || "Sentry issue";
  const description = text(first(body, ["data.issue.metadata.value", "data.event.message", "data.issue.culprit"]));
  return signal(common, {
    externalId: common.externalId === "unknown" ? clean(title) : common.externalId,
    title: clean(title),
    description: clean(description),
    stackTrace: cleanNullable(stackTrace) ?? cleanNullable(text(first(body, ["data.event.exception.values.0.value"]))),
    tags: collectTags(body, ["data.issue.project.name", "data.issue.culprit", "project.slug"]),
    links: common.links.length ? common.links : urlLinks([{ label: "Sentry issue", url: text(first(body, ["data.issue.permalink", "data.issue.url"])) }])
  });
}

function datadog(body: UnknownRecord, common: Common): IncidentSignal {
  const title = text(first(body, ["title", "monitor.name", "event_title"])) || "Datadog alert";
  const description = text(first(body, ["body", "message", "text"]));
  const tags = collectTags(body, ["tags"]);
  return signal(common, {
    title: clean(title),
    description: clean(description),
    service: common.service ?? cleanNullable(tags.service ?? tags.host ?? null),
    tags,
    links: common.links.length ? common.links : urlLinks([{ label: "Datadog event", url: text(first(body, ["link", "url"])) }])
  });
}

function pagerduty(body: UnknownRecord, common: Common): IncidentSignal {
  const title = text(first(body, ["event.payload.summary", "payload.summary", "messages.0.summary", "summary"])) || "PagerDuty incident";
  const details = first(body, ["event.payload.custom_details", "payload.custom_details"]);
  const description = details ? stringifyDetails(details) : text(first(body, ["event.payload.details", "payload.details", "messages.0.details"]));
  return signal(common, {
    title: clean(title),
    description: clean(description),
    service: common.service ?? cleanNullable(text(first(body, ["event.payload.source", "payload.source"]))),
    tags: collectTags(body, ["event.payload.custom_details", "payload.custom_details"]),
    links: common.links.length ? common.links : urlLinks([{ label: "PagerDuty incident", url: text(first(body, ["event.payload.html_url", "payload.html_url", "messages.0.html_url"])) }])
  });
}

function github(body: UnknownRecord, common: Common): IncidentSignal {
  const issue = record(body.issue);
  const title = text(first(issue, ["title"])) || "GitHub issue";
  return signal(common, {
    title: clean(title),
    description: clean(text(first(issue, ["body", "html_url"]))),
    service: common.service ?? cleanNullable(text(first(body, ["repository.full_name"]))),
    tags: collectTags(body, ["action", "repository.full_name", "issue.labels"]),
    links: urlLinks([{ label: "GitHub issue", url: text(first(issue, ["html_url"])) }])
  });
}

function mobileCrash(body: UnknownRecord, common: Common): IncidentSignal {
  const title = text(first(body, ["issue.title", "error.message", "exception.name", "crash.title", "name"])) || "Mobile crash";
  const description = text(first(body, ["issue.subtitle", "error.message", "exception.message", "crash.reason", "message"]));
  const stack = text(first(body, ["stack_trace", "stackTrace", "exception.stacktrace", "crash.stack_trace", "error.stacktrace"]));
  return signal(common, {
    title: clean(title),
    description: clean(description),
    stackTrace: cleanNullable(stack),
    tags: collectTags(body, ["device.model", "os.version", "app.version", "app.bundle_id", "issue.id"]),
    links: common.links
  });
}

function opentelemetry(body: UnknownRecord, common: Common): IncidentSignal {
  const logs = array(first(body, ["resourceLogs"]));
  const records: string[] = [];
  const tags: Record<string, string> = {};
  for (const resourceLog of logs.slice(0, 5)) {
    const item = record(resourceLog);
    for (const attribute of array(first(item, ["resource.attributes"]))) {
      const attr = record(attribute);
      const key = text(first(attr, ["key"]));
      const value = text(first(attr, ["value.stringValue", "value.intValue", "value.boolValue"]));
      if (key && value) tags[key] = clean(value);
    }
    for (const scopeLog of array(first(item, ["scopeLogs"]))) {
      for (const logRecord of array(first(record(scopeLog), ["logRecords"]))) {
        const log = record(logRecord);
        const severity = text(first(log, ["severityText"]));
        const message = text(first(log, ["body.stringValue", "body"]));
        if (message) records.push(`${severity ? `[${severity}] ` : ""}${message}`);
        if (records.length >= 20) break;
      }
    }
  }
  const title = records[0]?.slice(0, 160) || "OpenTelemetry log batch";
  return signal({
    ...common,
    service: common.service ?? tags["service.name"] ?? null,
    environment: common.environment ?? tags["deployment.environment"] ?? null
  }, {
    title: clean(title),
    description: clean(records.join("\n")),
    severity: common.severity,
    tags,
    links: common.links
  });
}

function generic(body: UnknownRecord, common: Common): IncidentSignal {
  const title = text(first(body, ["title", "summary", "message", "name", "error.message"])) || "Untitled incident";
  const description = text(first(body, ["description", "details", "body", "error.message", "message"]));
  const stack = text(first(body, ["stackTrace", "stack_trace", "stack", "exception.stacktrace", "error.stack"]));
  return signal(common, {
    title: clean(title),
    description: clean(description),
    stackTrace: cleanNullable(stack),
    tags: collectTags(body, ["tags", "metadata", "labels"]),
    links: common.links.length ? common.links : urlLinks([{ label: "Incident", url: text(first(body, ["url", "link", "permalink"])) }])
  });
}

function signal(common: Common, value: {
  title: string;
  description: string;
  stackTrace?: string | null;
  platform?: MobilePlatform;
  service?: string | null;
  tags?: Record<string, string>;
  links?: Array<{ label: string; url: string }>;
  externalId?: string;
  severity?: IncidentSeverity;
}): IncidentSignal {
  return {
    source: common.source,
    externalId: value.externalId ?? (common.externalId === "unknown" ? common.fingerprint ?? `${common.source}:${value.title.slice(0, 120)}` : common.externalId),
    title: value.title,
    description: value.description,
    severity: value.severity ?? common.severity,
    service: value.service ?? common.service,
    repositoryHint: common.repositoryHint,
    environment: common.environment,
    release: common.release,
    platform: value.platform ?? common.platform,
    fingerprint: common.fingerprint,
    stackTrace: value.stackTrace ?? null,
    tags: value.tags ?? {},
    links: value.links ?? common.links,
    occurredAt: common.occurredAt
  };
}

function normalizeSeverity(value: string): IncidentSeverity {
  const lower = value.toLowerCase();
  const mapped = lower.includes("critical") || lower.includes("fatal") || lower === "p1" || lower === "sev1"
    ? "critical"
    : lower.includes("error") || lower.includes("high") || lower === "p2" || lower === "sev2"
      ? "high"
      : lower.includes("warn") || lower.includes("medium") || lower === "p3" || lower === "sev3"
        ? "medium"
        : lower.includes("info") || lower.includes("debug") || lower.includes("low")
          ? "low"
          : "medium";
  return IncidentSeveritySchema.parse(mapped);
}

function normalizePlatform(value: string): MobilePlatform {
  const lower = value.toLowerCase();
  if (lower.includes("ios") || lower.includes("iphone") || lower.includes("ipad")) return "ios";
  if (lower.includes("android")) return "android";
  if (lower.includes("react")) return "react-native";
  if (lower.includes("flutter") || lower.includes("dart")) return "flutter";
  if (lower.includes("web") || lower.includes("browser")) return "web";
  return "unknown";
}

function collectTags(body: UnknownRecord, paths: string[]): Record<string, string> {
  const tags: Record<string, string> = {};
  for (const path of paths) {
    const value = first(body, [path]);
    if (Array.isArray(value)) {
      for (const tag of value.slice(0, 20)) {
        const raw = typeof tag === "string" ? tag : text(first(record(tag), ["name", "key"]));
        if (!raw) continue;
        const [key, ...rest] = raw.split(":");
        tags[key] = clean(rest.join(":") || "true");
      }
    } else if (value && typeof value === "object") {
      for (const [key, nested] of Object.entries(value as UnknownRecord).slice(0, 30)) {
        const rendered = typeof nested === "string" || typeof nested === "number" || typeof nested === "boolean" ? String(nested) : "";
        if (rendered) tags[key] = clean(rendered);
      }
    }
  }
  return Object.fromEntries(Object.entries(tags).slice(0, 40));
}

function collectLinks(body: UnknownRecord): Array<{ label: string; url: string }> {
  return urlLinks([
    { label: "Issue", url: text(first(body, ["data.issue.permalink", "issue.html_url", "event.payload.html_url", "link", "url"])) },
    { label: "Dashboard", url: text(first(body, ["dashboard_url", "monitor.url"])) }
  ]);
}

function urlLinks(items: Array<{ label: string; url: string }>): Array<{ label: string; url: string }> {
  return items.flatMap((item) => {
    try {
      const url = new URL(item.url);
      const rendered = url.toString();
      return (url.protocol === "http:" || url.protocol === "https:") && redactSecrets(rendered).redactions === 0
        ? [{ label: clean(item.label), url: rendered }]
        : [];
    } catch {
      return [];
    }
  }).slice(0, 10);
}

function stringifyDetails(value: unknown): string {
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return value.map(stringifyDetails).join("\n");
  if (value && typeof value === "object") return Object.entries(value as UnknownRecord).map(([key, nested]) => `${key}: ${stringifyDetails(nested)}`).join("\n");
  return String(value ?? "");
}

function record(value: unknown): UnknownRecord {
  return value && typeof value === "object" && !Array.isArray(value) ? value as UnknownRecord : {};
}

function array(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function first(value: UnknownRecord, paths: string[]): unknown {
  for (const candidate of paths) {
    let current: unknown = value;
    for (const segment of candidate.split(".")) {
      if (Array.isArray(current) && /^\d+$/.test(segment)) current = current[Number(segment)];
      else if (current && typeof current === "object") current = (current as UnknownRecord)[segment];
      else { current = undefined; break; }
    }
    if (current !== undefined && current !== null && current !== "") return current;
  }
  return undefined;
}

function text(value: unknown): string {
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (Array.isArray(value)) return value.map(text).filter(Boolean).join(", ");
  if (value && typeof value === "object") {
    const item = value as UnknownRecord;
    return text(item.stringValue ?? item.text ?? item.message ?? item.value);
  }
  return "";
}

function clean(value: string): string {
  return redactSecrets(value.replace(/\u0000/g, "").slice(0, 40_000)).content.slice(0, 20_000);
}

function cleanNullable(value: string | null | undefined): string | null {
  const cleaned = clean(value ?? "").trim();
  return cleaned ? cleaned : null;
}
