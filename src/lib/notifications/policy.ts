import { z } from "zod";
import type { NotificationIncident } from "./sinks";
import { notificationSettings } from "@/lib/runtime/settings";

export const NotificationPolicyRuleSchema = z.object({
  id: z.string().min(1),
  enabled: z.boolean().default(true),
  severity: z.array(z.enum(["critical", "high", "medium", "low", "info"])).optional(),
  sources: z.array(z.string()).optional(),
  services: z.array(z.string()).optional(),
  tenants: z.array(z.string()).optional(),
  minOccurrences: z.number().int().positive().optional(),
  sinks: z.array(z.string()).min(1),
  requireApproval: z.boolean().default(false)
});
export const NotificationPolicySchema = z.object({
  defaultAction: z.enum(["suppress", "notify"]).default("suppress"),
  rules: z.array(NotificationPolicyRuleSchema).default([])
});
export type NotificationPolicy = z.infer<typeof NotificationPolicySchema>;

export interface NotificationDecision {
  decision: "notify" | "suppress" | "approval-required";
  matchedRuleId: string | null;
  sinkIds: string[];
  reasons: string[];
}

export function evaluateNotificationPolicy(input: {
  policy: NotificationPolicy;
  incident: NotificationIncident & { tenant?: string; occurrences?: number };
  availableSinkIds: string[];
  approved?: boolean;
}): NotificationDecision {
  const { policy, incident, availableSinkIds, approved = false } = input;
  const rule = policy.rules.find((candidate) => {
    if (!candidate.enabled) return false;
    if (candidate.severity && !candidate.severity.includes(incident.severity)) return false;
    if (candidate.sources && !candidate.sources.includes(incident.source)) return false;
    if (candidate.services && !candidate.services.some((service) => service.toLowerCase() === (incident.service ?? "").toLowerCase())) return false;
    if (candidate.tenants && !candidate.tenants.includes(incident.tenant ?? "default")) return false;
    if (candidate.minOccurrences && (incident.occurrences ?? 1) < candidate.minOccurrences) return false;
    return true;
  });
  if (!rule) {
    return policy.defaultAction === "notify"
      ? { decision: "notify", matchedRuleId: null, sinkIds: availableSinkIds, reasons: ["default notify policy"] }
      : { decision: "suppress", matchedRuleId: null, sinkIds: [], reasons: ["default suppress policy"] };
  }
  const sinkIds = rule.sinks.filter((sink) => availableSinkIds.includes(sink));
  const reasons = [`matched rule ${rule.id}`];
  if (sinkIds.length === 0) return { decision: "suppress", matchedRuleId: rule.id, sinkIds: [], reasons: [...reasons, "no requested sink is configured"] };
  if (rule.requireApproval && !approved) return { decision: "approval-required", matchedRuleId: rule.id, sinkIds, reasons: [...reasons, "explicit approval required"] };
  return { decision: "notify", matchedRuleId: rule.id, sinkIds, reasons };
}

export function loadNotificationPolicy(value = notificationSettings().policy): NotificationPolicy {
  if (!value) return { defaultAction: "notify", rules: [] };
  return NotificationPolicySchema.parse(JSON.parse(value));
}
