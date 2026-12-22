import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createHmac } from "node:crypto";
import { verifyWebhookAuthorization } from "@/lib/intake/auth";

const previous = {
  github: process.env.CAUSEHOUND_GITHUB_WEBHOOK_SECRET,
  sentry: process.env.CAUSEHOUND_SENTRY_CLIENT_SECRET,
  shared: process.env.CAUSEHOUND_WEBHOOK_SECRET,
  tenants: process.env.CAUSEHOUND_TENANT_WEBHOOK_SECRETS,
  defaultTenant: process.env.CAUSEHOUND_TENANT_ID
};
beforeEach(() => {
  delete process.env.CAUSEHOUND_TENANT_WEBHOOK_SECRETS;
  delete process.env.CAUSEHOUND_TENANT_ID;
  process.env.CAUSEHOUND_GITHUB_WEBHOOK_SECRET = "github-secret";
  process.env.CAUSEHOUND_SENTRY_CLIENT_SECRET = "sentry-secret";
  process.env.CAUSEHOUND_WEBHOOK_SECRET = "shared-secret";
});
afterEach(() => {
  if (previous.github === undefined) delete process.env.CAUSEHOUND_GITHUB_WEBHOOK_SECRET; else process.env.CAUSEHOUND_GITHUB_WEBHOOK_SECRET = previous.github;
  if (previous.sentry === undefined) delete process.env.CAUSEHOUND_SENTRY_CLIENT_SECRET; else process.env.CAUSEHOUND_SENTRY_CLIENT_SECRET = previous.sentry;
  if (previous.shared === undefined) delete process.env.CAUSEHOUND_WEBHOOK_SECRET; else process.env.CAUSEHOUND_WEBHOOK_SECRET = previous.shared;
  if (previous.tenants === undefined) delete process.env.CAUSEHOUND_TENANT_WEBHOOK_SECRETS; else process.env.CAUSEHOUND_TENANT_WEBHOOK_SECRETS = previous.tenants;
  if (previous.defaultTenant === undefined) delete process.env.CAUSEHOUND_TENANT_ID; else process.env.CAUSEHOUND_TENANT_ID = previous.defaultTenant;
});

describe("vendor webhook signatures", () => {
  it("verifies GitHub X-Hub-Signature-256 over the raw body", () => {
    const body = '{"action":"opened"}';
    const digest = createHmac("sha256", "github-secret").update(body).digest("hex");
    expect(verifyWebhookAuthorization(new Headers({ "x-hub-signature-256": `sha256=${digest}` }), body)).toEqual({ ok: true, source: "github", tenant: "default" });
    expect(verifyWebhookAuthorization(new Headers({ "x-hub-signature-256": `sha256=${"0".repeat(64)}` }), body).ok).toBe(false);
  });

  it("verifies Sentry-Hook-Signature over the raw body", () => {
    const body = '{"resource":"issue"}';
    const digest = createHmac("sha256", "sentry-secret").update(body).digest("hex");
    expect(verifyWebhookAuthorization(new Headers({ "sentry-hook-signature": digest }), body)).toEqual({ ok: true, source: "sentry", tenant: "default" });
    expect(verifyWebhookAuthorization(new Headers({ "sentry-hook-signature": "bad" }), body).ok).toBe(false);
  });

  it("fails closed when a vendor signature secret is missing", () => {
    delete process.env.CAUSEHOUND_GITHUB_WEBHOOK_SECRET;
    const result = verifyWebhookAuthorization(new Headers({ "x-hub-signature-256": `sha256=${"a".repeat(64)}` }), "{}");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.status).toBe(503);
  });

  it("retains the shared-secret fallback for non-vendor senders", () => {
    expect(verifyWebhookAuthorization(new Headers({ authorization: "Bearer shared-secret" }))).toEqual({ ok: true, source: "generic", tenant: "default" });
    expect(verifyWebhookAuthorization(new Headers({ authorization: "Bearer wrong" })).ok).toBe(false);
  });

  it("rotates per-source HMAC secrets without a downtime window", () => {
    process.env.CAUSEHOUND_DATADOG_WEBHOOK_SECRET = "old-datadog,new-datadog";
    const body = '{"alert":"latency"}';
    const oldDigest = createHmac("sha256", "old-datadog").update(body).digest("hex");
    const newDigest = createHmac("sha256", "new-datadog").update(body).digest("hex");
    const headers = (digest: string) => new Headers({ "x-causehound-source": "datadog", "x-causehound-signature": `sha256=${digest}` });
    expect(verifyWebhookAuthorization(headers(oldDigest), body)).toEqual({ ok: true, source: "datadog", tenant: "default" });
    expect(verifyWebhookAuthorization(headers(newDigest), body)).toEqual({ ok: true, source: "datadog", tenant: "default" });
    expect(verifyWebhookAuthorization(headers("0".repeat(64)), body).ok).toBe(false);
    delete process.env.CAUSEHOUND_DATADOG_WEBHOOK_SECRET;
  });

  it("binds credentials to tenants and rejects a mismatched tenant header", () => {
    process.env.CAUSEHOUND_TENANT_WEBHOOK_SECRETS = JSON.stringify({ acme: ["acme-current", "acme-old"], beta: "beta-secret" });
    expect(verifyWebhookAuthorization(new Headers({ authorization: "Bearer acme-current", "x-causehound-tenant": "acme" }))).toEqual({ ok: true, source: "generic", tenant: "acme" });
    expect(verifyWebhookAuthorization(new Headers({ authorization: "Bearer acme-old" }))).toEqual({ ok: true, source: "generic", tenant: "acme" });
    expect(verifyWebhookAuthorization(new Headers({ authorization: "Bearer beta-secret", "x-causehound-tenant": "acme" }))).toMatchObject({ ok: false, status: 403 });

    const body = '{"tenant":"acme"}';
    const digest = createHmac("sha256", "acme-current").update(body).digest("hex");
    expect(verifyWebhookAuthorization(new Headers({ "x-hub-signature-256": `sha256=${digest}`, "x-causehound-tenant": "acme" }), body)).toEqual({ ok: true, source: "github", tenant: "acme" });
    expect(verifyWebhookAuthorization(new Headers({ "x-hub-signature-256": `sha256=${digest}`, "x-causehound-tenant": "beta" }), body)).toMatchObject({ ok: false, status: 403 });
  });

  it("does not let a deployment-wide secret select another tenant", () => {
    expect(verifyWebhookAuthorization(new Headers({ authorization: "Bearer shared-secret", "x-causehound-tenant": "default" }))).toMatchObject({ ok: true, tenant: "default" });
    expect(verifyWebhookAuthorization(new Headers({ authorization: "Bearer shared-secret", "x-causehound-tenant": "acme" }))).toMatchObject({ ok: false, status: 403 });
  });

  it("scopes tenant credentials to the authenticated source", () => {
    process.env.CAUSEHOUND_TENANT_WEBHOOK_SECRETS = JSON.stringify({ acme: { generic: "acme-generic", github: ["acme-github", "acme-github-old"] } });
    expect(verifyWebhookAuthorization(new Headers({ authorization: "Bearer acme-generic", "x-causehound-tenant": "acme" }))).toEqual({ ok: true, source: "generic", tenant: "acme" });

    const body = '{"action":"opened"}';
    const github = createHmac("sha256", "acme-github").update(body).digest("hex");
    expect(verifyWebhookAuthorization(new Headers({ "x-hub-signature-256": `sha256=${github}`, "x-causehound-tenant": "acme" }), body)).toEqual({ ok: true, source: "github", tenant: "acme" });

    const wrongSource = createHmac("sha256", "acme-generic").update(body).digest("hex");
    expect(verifyWebhookAuthorization(new Headers({ "x-hub-signature-256": `sha256=${wrongSource}`, "x-causehound-tenant": "acme" }), body)).toMatchObject({ ok: false, status: 401 });
  });

  it("fails closed on malformed or ambiguous tenant credentials", () => {
    process.env.CAUSEHOUND_TENANT_WEBHOOK_SECRETS = "not-json";
    expect(verifyWebhookAuthorization(new Headers({ authorization: "Bearer shared-secret" }))).toMatchObject({ ok: false, status: 503 });
    process.env.CAUSEHOUND_TENANT_WEBHOOK_SECRETS = JSON.stringify({ acme: "same-secret", beta: "same-secret" });
    expect(verifyWebhookAuthorization(new Headers({ authorization: "Bearer same-secret" }))).toMatchObject({ ok: false, status: 503 });
  });
});
