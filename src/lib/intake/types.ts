import { z } from "zod";

export const IncidentSourceSchema = z.enum([
  "generic",
  "sentry",
  "datadog",
  "pagerduty",
  "github",
  "crashlytics",
  "bugsnag",
  "opentelemetry"
]);
export type IncidentSource = z.infer<typeof IncidentSourceSchema>;

export const IncidentSeveritySchema = z.enum(["critical", "high", "medium", "low", "info"]);
export type IncidentSeverity = z.infer<typeof IncidentSeveritySchema>;

export const MobilePlatformSchema = z.enum(["ios", "android", "react-native", "flutter", "web", "unknown"]);
export type MobilePlatform = z.infer<typeof MobilePlatformSchema>;

export const IncidentStatusSchema = z.enum(["new", "triaged", "investigating", "resolved", "ignored"]);
export type IncidentStatus = z.infer<typeof IncidentStatusSchema>;

export const IncidentEscalationSchema = z.object({
  id: z.string(),
  at: z.string(),
  by: z.string(),
  target: z.string(),
  reason: z.string().nullable()
});
export type IncidentEscalation = z.infer<typeof IncidentEscalationSchema>;

export const IncidentLinkSchema = z.object({
  label: z.string(),
  url: z.string().url()
});

export const IncidentSignalSchema = z.object({
  source: IncidentSourceSchema,
  externalId: z.string().min(1),
  title: z.string().min(1),
  description: z.string(),
  severity: IncidentSeveritySchema,
  service: z.string().nullable(),
  repositoryHint: z.string().nullable(),
  environment: z.string().nullable(),
  release: z.string().nullable(),
  platform: MobilePlatformSchema,
  fingerprint: z.string().nullable(),
  stackTrace: z.string().nullable(),
  tags: z.record(z.string(), z.string()),
  links: z.array(IncidentLinkSchema),
  occurredAt: z.string().nullable()
});
export type IncidentSignal = z.infer<typeof IncidentSignalSchema>;

export const StoredIncidentSchema = IncidentSignalSchema.extend({
  id: z.string(),
  tenant: z.string().default("default"),
  dedupeKey: z.string(),
  rawPayloadHash: z.string(),
  receivedAt: z.string(),
  firstSeenAt: z.string(),
  lastSeenAt: z.string(),
  occurrences: z.number().int().positive(),
  events: z.array(z.object({ id: z.string(), at: z.string(), rawPayloadHash: z.string(), externalId: z.string() })).default([]),
  status: IncidentStatusSchema,
  mergedInto: z.string().nullable().default(null),
  assignee: z.string().nullable().default(null),
  acknowledgedAt: z.string().nullable().default(null),
  acknowledgedBy: z.string().nullable().default(null),
  escalations: z.array(IncidentEscalationSchema).default([]),
  resolvedAt: z.string().nullable().default(null),
  resolvedBy: z.string().nullable().default(null),
  notes: z.array(z.object({ id: z.string(), at: z.string(), by: z.string(), body: z.string() })).default([]),
  statusHistory: z.array(z.object({
    status: IncidentStatusSchema,
    at: z.string(),
    by: z.string()
  })).default([]),
  triage: z.object({
    likelyMobile: z.boolean(),
    hasStackTrace: z.boolean(),
    requiresHumanReview: z.boolean(),
    signalKinds: z.array(z.string()),
    suggestedQuery: z.string(),
    dedupeConfidence: z.enum(["high", "medium", "low"])
  })
});
export type StoredIncident = z.infer<typeof StoredIncidentSchema>;
