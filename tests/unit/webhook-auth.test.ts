import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createHmac } from "node:crypto";
import { verifyWebhookAuthorization } from "@/lib/intake/auth";

const previous = {
  github: process.env.REPOCAUSAL_GITHUB_WEBHOOK_SECRET,
  sentry: process.env.REPOCAUSAL_SENTRY_CLIENT_SECRET,
  shared: process.env.REPOCAUSAL_WEBHOOK_SECRET
};
beforeEach(() => {
  process.env.REPOCAUSAL_GITHUB_WEBHOOK_SECRET = "github-secret";
  process.env.REPOCAUSAL_SENTRY_CLIENT_SECRET = "sentry-secret";
  process.env.REPOCAUSAL_WEBHOOK_SECRET = "shared-secret";
});
afterEach(() => {
  if (previous.github === undefined) delete process.env.REPOCAUSAL_GITHUB_WEBHOOK_SECRET; else process.env.REPOCAUSAL_GITHUB_WEBHOOK_SECRET = previous.github;
  if (previous.sentry === undefined) delete process.env.REPOCAUSAL_SENTRY_CLIENT_SECRET; else process.env.REPOCAUSAL_SENTRY_CLIENT_SECRET = previous.sentry;
  if (previous.shared === undefined) delete process.env.REPOCAUSAL_WEBHOOK_SECRET; else process.env.REPOCAUSAL_WEBHOOK_SECRET = previous.shared;
});

describe("vendor webhook signatures", () => {
  it("verifies GitHub X-Hub-Signature-256 over the raw body", () => {
    const body = '{"action":"opened"}';
    const digest = createHmac("sha256", "github-secret").update(body).digest("hex");
    expect(verifyWebhookAuthorization(new Headers({ "x-hub-signature-256": `sha256=${digest}` }), body)).toEqual({ ok: true, source: "github" });
    expect(verifyWebhookAuthorization(new Headers({ "x-hub-signature-256": `sha256=${"0".repeat(64)}` }), body).ok).toBe(false);
  });

  it("verifies Sentry-Hook-Signature over the raw body", () => {
    const body = '{"resource":"issue"}';
    const digest = createHmac("sha256", "sentry-secret").update(body).digest("hex");
    expect(verifyWebhookAuthorization(new Headers({ "sentry-hook-signature": digest }), body)).toEqual({ ok: true, source: "sentry" });
    expect(verifyWebhookAuthorization(new Headers({ "sentry-hook-signature": "bad" }), body).ok).toBe(false);
  });

  it("fails closed when a vendor signature secret is missing", () => {
    delete process.env.REPOCAUSAL_GITHUB_WEBHOOK_SECRET;
    const result = verifyWebhookAuthorization(new Headers({ "x-hub-signature-256": `sha256=${"a".repeat(64)}` }), "{}");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.status).toBe(503);
  });

  it("retains the shared-secret fallback for non-vendor senders", () => {
    expect(verifyWebhookAuthorization(new Headers({ authorization: "Bearer shared-secret" }))).toEqual({ ok: true, source: "generic" });
    expect(verifyWebhookAuthorization(new Headers({ authorization: "Bearer wrong" })).ok).toBe(false);
  });

  it("rotates per-source HMAC secrets without a downtime window", () => {
    process.env.REPOCAUSAL_DATADOG_WEBHOOK_SECRET = "old-datadog,new-datadog";
    const body = '{"alert":"latency"}';
    const oldDigest = createHmac("sha256", "old-datadog").update(body).digest("hex");
    const newDigest = createHmac("sha256", "new-datadog").update(body).digest("hex");
    const headers = (digest: string) => new Headers({ "x-repocausal-source": "datadog", "x-repocausal-signature": `sha256=${digest}` });
    expect(verifyWebhookAuthorization(headers(oldDigest), body)).toEqual({ ok: true, source: "datadog" });
    expect(verifyWebhookAuthorization(headers(newDigest), body)).toEqual({ ok: true, source: "datadog" });
    expect(verifyWebhookAuthorization(headers("0".repeat(64)), body).ok).toBe(false);
    delete process.env.REPOCAUSAL_DATADOG_WEBHOOK_SECRET;
  });
});
