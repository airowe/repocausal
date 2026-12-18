import type { StoredIncident } from "./types";

export type PriorityBand = "P0" | "P1" | "P2" | "P3";
export interface IncidentPriority { score: number; band: PriorityBand; reasons: string[] }

export function scoreIncidentPriority(incident: Pick<StoredIncident, "severity" | "occurrences" | "stackTrace" | "triage" | "mergedInto" | "lastSeenAt">, now = Date.now()): IncidentPriority {
  if (incident.mergedInto) return { score: 0, band: "P3", reasons: ["merged into another incident"] };
  const severity = { critical: 45, high: 32, medium: 18, low: 8, info: 2 }[incident.severity];
  const occurrences = Math.min(15, Math.round(Math.log2(incident.occurrences + 1) * 5));
  const stack = incident.stackTrace ? 10 : 0;
  const mobile = incident.triage.likelyMobile ? 5 : 0;
  const review = incident.triage.requiresHumanReview ? 8 : 0;
  const ageHours = Math.max(0, (now - Date.parse(incident.lastSeenAt)) / 3_600_000);
  const recency = ageHours <= 24 ? 7 : ageHours <= 168 ? 4 : 1;
  const score = Math.min(100, severity + occurrences + stack + mobile + review + recency);
  const band: PriorityBand = score >= 70 ? "P0" : score >= 50 ? "P1" : score >= 30 ? "P2" : "P3";
  const reasons = [`${incident.severity} severity +${severity}`, `${incident.occurrences} occurrence(s) +${occurrences}`, stack ? `stack trace +${stack}` : null, mobile ? `mobile signal +${mobile}` : null, review ? `human review +${review}` : null, `recency +${recency}`].filter((item): item is string => Boolean(item));
  return { score, band, reasons };
}
