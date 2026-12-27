import { describe, expect, it } from "vitest";
import { buildSetupChecks } from "@/lib/runtime/setup-checks";

const missing = {
  postgres: false,
  cmk: false,
  oidc: false,
  saml: false,
  webhook: false,
  retentionDays: 0,
  metricsToken: false,
  readyProviders: 0,
  totalProviders: 3,
  huseWorker: false
};

describe("first-run setup checks", () => {
  it("gives every recommended check a concrete environment variable, command or doc link", () => {
    const checks = buildSetupChecks(missing);
    expect(checks).toHaveLength(10);
    expect(checks.filter((check) => check.status === "recommended")).toHaveLength(9);
    const worker = checks.find((check) => check.label === "Huse worker");
    expect(worker?.action?.command).toBe("huse worker --analysis <incident.json>");
    const webhook = checks.find((check) => check.label === "Intake credentials");
    expect(webhook?.action).toMatchObject({ env: "CAUSEHOUND_TENANT_WEBHOOK_SECRETS" });
    expect(webhook?.action?.command).toContain("CAUSEHOUND_TENANT_WEBHOOK_SECRETS");
    const metrics = checks.find((check) => check.label === "Metrics");
    expect(metrics?.action).toMatchObject({ env: "CAUSEHOUND_METRICS_TOKEN" });
    expect(metrics?.action?.command).toContain("openssl rand");
    const encryption = checks.find((check) => check.label === "Customer encryption");
    expect(encryption?.action).toMatchObject({ env: "CAUSEHOUND_CMK_FILE" });
    for (const check of checks.filter((item) => item.status !== "ready")) {
      expect(check.action, `${check.label} needs an action`).toBeDefined();
      expect(Boolean(check.action?.env || check.action?.command || check.action?.docHref), `${check.label} needs a concrete action`).toBe(true);
    }
  });

  it("clears recommended checks when the deployment posture is configured", () => {
    const checks = buildSetupChecks({
      postgres: true,
      cmk: true,
      oidc: true,
      saml: false,
      webhook: true,
      retentionDays: 30,
      metricsToken: true,
      readyProviders: 2,
      totalProviders: 3,
      huseWorker: true
    });
    expect(checks.filter((check) => check.status === "ready")).toHaveLength(9);
    expect(checks.find((check) => check.label === "Huse worker")?.status).toBe("ready");
    expect(checks.find((check) => check.label === "Replica posture")?.status).toBe("recommended");
    expect(checks.find((check) => check.label === "Execution provider")?.detail).toBe("2 of 3 provider(s) report available.");
  });
});
