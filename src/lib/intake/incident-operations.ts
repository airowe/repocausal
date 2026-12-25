import { sha256 } from "@/lib/hash";
import type { IncidentSignal, IncidentStatus, StoredIncident } from "./types";

export function transitionIncidentStatus(incident: StoredIncident, status: IncidentStatus, actor: string, at = new Date().toISOString()): StoredIncident {
  const resolved = status === "resolved";
  const reopened = status === "triaged" || status === "investigating";
  return {
    ...incident,
    status,
    resolvedAt: resolved ? at : reopened ? null : incident.resolvedAt,
    resolvedBy: resolved ? actor : reopened ? null : incident.resolvedBy,
    statusHistory: [...incident.statusHistory, { status, at, by: actor }]
  };
}

export function acknowledgeIncident(incident: StoredIncident, actor: string, assignee?: string | null, at = new Date().toISOString()): StoredIncident {
  const nextAssignee = assignee === undefined ? incident.assignee : normalizeAssignee(assignee);
  const assignment = assignee === undefined ? "" : nextAssignee ? `; assigned ${nextAssignee}` : "; unassigned";
  return {
    ...incident,
    status: "investigating",
    acknowledgedAt: incident.acknowledgedAt ?? at,
    acknowledgedBy: incident.acknowledgedBy ?? actor,
    assignee: nextAssignee,
    resolvedAt: null,
    resolvedBy: null,
    statusHistory: [...incident.statusHistory, { status: "investigating", at, by: `${actor} acknowledged${assignment}` }]
  };
}

export function escalateIncident(incident: StoredIncident, target: string, reason: string | null, actor: string, at = new Date().toISOString()): StoredIncident {
  const cleanTarget = target.trim();
  if (!cleanTarget || cleanTarget.length > 320 || /[\r\n]/.test(cleanTarget)) throw new Error("Invalid escalation target");
  const cleanReason = reason?.trim().slice(0, 1_000) || null;
  const escalation = {
    id: sha256(`${incident.id}:${at}:${cleanTarget}:${incident.escalations.length}`).slice(0, 16),
    at,
    by: actor,
    target: cleanTarget,
    reason: cleanReason
  };
  return {
    ...incident,
    status: "investigating",
    assignee: cleanTarget,
    resolvedAt: null,
    resolvedBy: null,
    escalations: [...incident.escalations, escalation].slice(-100),
    statusHistory: [...incident.statusHistory, { status: "investigating", at, by: `${actor} escalated to ${cleanTarget}${cleanReason ? `: ${cleanReason}` : ""}` }]
  };
}

export function higherSeverity(left: StoredIncident["severity"], right: StoredIncident["severity"]): StoredIncident["severity"] {
  const rank = { info: 0, low: 1, medium: 2, high: 3, critical: 4 } as const;
  return rank[right] > rank[left] ? right : left;
}

export function dedupeLinks(links: StoredIncident["links"]): StoredIncident["links"] {
  const seen = new Set<string>();
  return links.filter((link) => {
    if (seen.has(link.url)) return false;
    seen.add(link.url);
    return true;
  }).slice(0, 10);
}

export function normalizeAssignee(assignee: string | null | undefined): string | null {
  if (assignee && (assignee.length > 320 || /[\r\n]/.test(assignee))) throw new Error("Invalid assignee");
  return assignee?.trim() || null;
}

export function validateIncidentTags(tags: Record<string, string>): void {
  for (const [key, value] of Object.entries(tags)) {
    if (!key.trim() || key.length > 100 || value.length > 500 || /[\r\n]/.test(key + value)) throw new Error("Invalid tag");
  }
}

export function createIncidentFromSignal(
  signal: IncidentSignal,
  input: { id: string; tenant: string; dedupeKey: string; rawPayloadHash: string; event: StoredIncident["events"][number]; triage: StoredIncident["triage"]; now: string }
): StoredIncident {
  return {
    ...signal,
    id: input.id,
    tenant: input.tenant,
    dedupeKey: input.dedupeKey,
    rawPayloadHash: input.rawPayloadHash,
    receivedAt: input.now,
    firstSeenAt: input.now,
    lastSeenAt: input.now,
    occurrences: 1,
    events: [input.event],
    status: "new",
    mergedInto: null,
    assignee: null,
    acknowledgedAt: null,
    acknowledgedBy: null,
    escalations: [],
    resolvedAt: null,
    resolvedBy: null,
    notes: [],
    statusHistory: [{ status: "new", at: input.now, by: "webhook" }],
    triage: input.triage
  };
}

export function applySignalToIncident(
  existing: StoredIncident,
  signal: IncidentSignal,
  input: { rawPayloadHash: string; event: StoredIncident["events"][number]; triage: StoredIncident["triage"]; now: string }
): StoredIncident {
  return {
    ...existing,
    title: signal.title,
    description: signal.description || existing.description,
    severity: higherSeverity(existing.severity, signal.severity),
    service: signal.service ?? existing.service,
    repositoryHint: signal.repositoryHint ?? existing.repositoryHint,
    environment: signal.environment ?? existing.environment,
    release: signal.release ?? existing.release,
    platform: signal.platform !== "unknown" ? signal.platform : existing.platform,
    fingerprint: signal.fingerprint ?? existing.fingerprint,
    stackTrace: signal.stackTrace ?? existing.stackTrace,
    tags: { ...existing.tags, ...signal.tags },
    links: dedupeLinks([...existing.links, ...signal.links]),
    occurredAt: signal.occurredAt ?? existing.occurredAt,
    lastSeenAt: input.now,
    occurrences: existing.occurrences + 1,
    events: [...existing.events, input.event].slice(-100),
    rawPayloadHash: input.rawPayloadHash,
    triage: input.triage
  };
}

export function mergeIncidents(target: StoredIncident, source: StoredIncident, actor: string, at = new Date().toISOString()): { target: StoredIncident; source: StoredIncident } {
  return {
    target: {
      ...target,
      occurrences: target.occurrences + source.occurrences,
      events: [...target.events, ...source.events].slice(-100),
      tags: { ...target.tags, ...source.tags },
      links: dedupeLinks([...target.links, ...source.links]),
      escalations: [...target.escalations, ...source.escalations].slice(-100),
      lastSeenAt: [target.lastSeenAt, source.lastSeenAt, at].sort().at(-1) ?? at,
      statusHistory: [...target.statusHistory, { status: target.status, at, by: `${actor} merged ${source.id}` }]
    },
    source: {
      ...source,
      mergedInto: target.id,
      status: "ignored",
      statusHistory: [...source.statusHistory, { status: "ignored", at, by: `${actor} merged into ${target.id}` }]
    }
  };
}

export function splitIncidentEvents(source: StoredIncident, eventIds: string[], actor: string, at = new Date().toISOString()): { source: StoredIncident; detached: StoredIncident } | null {
  if (eventIds.length === 0) return null;
  const selectedIds = new Set(eventIds);
  const selected = source.events.filter((event) => selectedIds.has(event.id));
  if (selected.length !== selectedIds.size) return null;
  const remaining = source.events.filter((event) => !selectedIds.has(event.id));
  const newId = sha256([source.id, ...[...selectedIds].sort()].join(":")).slice(0, 16);
  return {
    source: {
      ...source,
      occurrences: Math.max(0, source.occurrences - selected.length),
      events: remaining,
      status: remaining.length === 0 ? "ignored" : source.status,
      statusHistory: [...source.statusHistory, { status: remaining.length === 0 ? "ignored" : source.status, at, by: `${actor} split ${selected.length} event(s)` }]
    },
    detached: {
      ...source,
      id: newId,
      dedupeKey: sha256(`${source.dedupeKey}:${[...selectedIds].sort().join(":")}`),
      occurrences: selected.length,
      events: selected,
      firstSeenAt: selected[0].at,
      lastSeenAt: selected.at(-1)!.at,
      status: "new",
      mergedInto: null,
      statusHistory: [{ status: "new", at, by: `${actor} split from ${source.id}` }]
    }
  };
}

export function updateIncidentSeverity(incident: StoredIncident, severity: StoredIncident["severity"], actor: string, at = new Date().toISOString()): StoredIncident {
  return {
    ...incident,
    severity,
    statusHistory: [...incident.statusHistory, { status: incident.status, at, by: `${actor} set severity ${severity}` }]
  };
}

export function updateIncidentTags(incident: StoredIncident, tags: Record<string, string>, remove: string[], actor: string, at = new Date().toISOString()): StoredIncident {
  validateIncidentTags(tags);
  const next = Object.fromEntries(Object.entries(incident.tags).filter(([key]) => !remove.includes(key)));
  for (const [key, value] of Object.entries(tags)) next[key.trim()] = value.trim();
  return { ...incident, tags: next, statusHistory: [...incident.statusHistory, { status: incident.status, at, by: `${actor} updated tags` }] };
}

export function assignIncident(incident: StoredIncident, assignee: string | null, actor: string, at = new Date().toISOString()): StoredIncident {
  const normalized = normalizeAssignee(assignee);
  return {
    ...incident,
    assignee: normalized,
    statusHistory: [...incident.statusHistory, { status: incident.status, at, by: `${actor} assigned ${normalized ?? "unassigned"}` }]
  };
}

export function addIncidentNote(incident: StoredIncident, body: string, actor: string, at = new Date().toISOString()): StoredIncident {
  const text = body.trim();
  if (!text || text.length > 8_000) throw new Error("Note must be between 1 and 8000 characters");
  return {
    ...incident,
    notes: [...incident.notes, { id: sha256(`${incident.id}:${at}:${text}`).slice(0, 16), at, by: actor, body: text }].slice(-200)
  };
}

export function buildTriage(signal: IncidentSignal): StoredIncident["triage"] {
  const likelyMobile = ["crashlytics", "bugsnag"].includes(signal.source) || ["ios", "android", "react-native", "flutter"].includes(signal.platform);
  const hasStackTrace = Boolean(signal.stackTrace?.trim());
  const signalKinds = [
    hasStackTrace ? "crash" : null,
    likelyMobile ? "mobile" : null,
    ["datadog", "pagerduty"].includes(signal.source) ? "alert" : null,
    signal.source === "github" ? "issue" : null,
    signal.source === "opentelemetry" ? "telemetry" : null
  ].filter((item): item is string => Boolean(item));
  const suggestedQuery = [
    signal.title,
    signal.description,
    signal.stackTrace,
    signal.repositoryHint ? `Repository hint: ${signal.repositoryHint}` : null,
    signal.service ? `Service: ${signal.service}` : null,
    signal.platform !== "unknown" ? `Platform: ${signal.platform}` : null
  ].filter(Boolean).join("\n\n").slice(0, 12_000);
  return {
    likelyMobile,
    hasStackTrace,
    requiresHumanReview: ["critical", "high"].includes(signal.severity) || !signal.repositoryHint || !hasStackTrace,
    signalKinds: signalKinds.length ? signalKinds : ["report"],
    suggestedQuery,
    dedupeConfidence: signal.fingerprint || signal.externalId !== "unknown" ? "high" : signal.service ? "medium" : "low"
  };
}
