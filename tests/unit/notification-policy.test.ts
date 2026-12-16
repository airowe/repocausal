import { describe, expect, it } from "vitest";
import { evaluateNotificationPolicy, loadNotificationPolicy, NotificationPolicySchema } from "@/lib/notifications/policy";

const incident = { id: "1", title: "Crash", description: "d", severity: "critical" as const, source: "crashlytics" as const, service: "checkout", repositoryHint: "mobile/checkout", tenant: "acme", occurrences: 4 };
const policy = NotificationPolicySchema.parse({
  defaultAction: "suppress",
  rules: [
    { id: "mobile-critical", severity: ["critical"], services: ["checkout"], minOccurrences: 3, tenants: ["acme"], sinks: ["pagerduty", "slack"], requireApproval: true },
    { id: "all-slack", sinks: ["slack"] }
  ]
});

describe("notification policy", () => {
  it("matches ordered rules and requires explicit approval", () => {
    expect(evaluateNotificationPolicy({ policy, incident, availableSinkIds: ["slack", "pagerduty"] })).toMatchObject({ decision: "approval-required", matchedRuleId: "mobile-critical", sinkIds: ["pagerduty", "slack"] });
    expect(evaluateNotificationPolicy({ policy, incident, availableSinkIds: ["slack", "pagerduty"], approved: true })).toMatchObject({ decision: "notify", matchedRuleId: "mobile-critical" });
  });

  it("falls through when a condition does not match", () => {
    expect(evaluateNotificationPolicy({ policy, incident: { ...incident, tenant: "other" }, availableSinkIds: ["slack"] })).toMatchObject({ decision: "notify", matchedRuleId: "all-slack", sinkIds: ["slack"] });
  });

  it("suppresses when the requested sinks are unavailable", () => {
    expect(evaluateNotificationPolicy({ policy, incident, availableSinkIds: [], approved: true })).toMatchObject({ decision: "suppress", matchedRuleId: "mobile-critical" });
  });

  it("loads an operator policy and defaults to notify when unset", () => {
    expect(loadNotificationPolicy(undefined).defaultAction).toBe("notify");
    expect(loadNotificationPolicy(JSON.stringify({ defaultAction: "suppress", rules: [{ id: "x", sinks: ["slack"] }] })).rules[0].id).toBe("x");
  });
});
