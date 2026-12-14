import { describe, expect, it } from "vitest";
import { normalizeIncident } from "@/lib/intake/normalize";

describe("incident normalization", () => {
  it("normalizes a Sentry issue and extracts the stack trace", () => {
    const signal = normalizeIncident("sentry", {
      project: { slug: "mobile-checkout" },
      data: {
        issue: { id: "SENTRY-42", title: "TypeError in checkout", level: "error", culprit: "checkout.ts", permalink: "https://sentry.example/issues/42" },
        event: {
          exception: { values: [{ value: "Cannot read properties of undefined", stacktrace: { frames: [
            { function: "renderCart", filename: "src/cart.ts", lineno: 17 },
            { function: "checkout", filename: "src/checkout.ts", lineno: 44 }
          ] } }] }
        }
      }
    });
    expect(signal.source).toBe("sentry");
    expect(signal.externalId).toBe("SENTRY-42");
    expect(signal.severity).toBe("high");
    expect(signal.service).toBe("mobile-checkout");
    expect(signal.stackTrace).toContain("renderCart (src/cart.ts:17)");
    expect(signal.links[0]?.url).toContain("sentry.example");
  });

  it("normalizes a mobile crash and recognizes its platform", () => {
    const signal = normalizeIncident(null, {
      id: "crash-9",
      platform: "android",
      app: { version: "4.2.0", bundle_id: "com.example.app" },
      device: { model: "Pixel 9" },
      exception: { name: "IllegalStateException", message: "Fragment not attached", stacktrace: "at CheckoutFragment.onStart(Checkout.kt:91)" },
      severity: "fatal"
    });
    expect(signal.source).toBe("crashlytics");
    expect(signal.platform).toBe("android");
    expect(signal.severity).toBe("critical");
    expect(signal.stackTrace).toContain("CheckoutFragment");
    expect(signal.release).toBe("4.2.0");
  });

  it("normalizes OpenTelemetry logs and redacts credentials", () => {
    const signal = normalizeIncident("opentelemetry", {
      resourceLogs: [{
        resource: { attributes: [{ key: "service.name", value: { stringValue: "payments" } }, { key: "deployment.environment", value: { stringValue: "prod" } }] },
        scopeLogs: [{ logRecords: [
          { severityText: "ERROR", body: { stringValue: "request failed with Bearer abcdefghijklmnopqrstuvwxyz" } },
          { severityText: "WARN", body: { stringValue: "retry scheduled" } }
        ] }]
      }]
    });
    expect(signal.source).toBe("opentelemetry");
    expect(signal.service).toBe("payments");
    expect(signal.environment).toBe("prod");
    expect(signal.description).toContain("[REDACTED]");
    expect(signal.description).not.toContain("abcdefghijklmnopqrstuvwxyz");
    expect(signal.tags["service.name"]).toBe("payments");
  });

  it("keeps a generic report usable when no vendor fields exist", () => {
    const signal = normalizeIncident(undefined, {
      summary: "Background job exceeded its deadline",
      details: "The queue worker stopped after 30 seconds",
      severity: "warning",
      repository: "jobs/worker",
      tags: { queue: "critical" }
    });
    expect(signal.source).toBe("generic");
    expect(signal.title).toBe("Background job exceeded its deadline");
    expect(signal.severity).toBe("medium");
    expect(signal.repositoryHint).toBe("jobs/worker");
    expect(signal.tags.queue).toBe("critical");
  });
});
