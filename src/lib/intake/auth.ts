import { createHmac, timingSafeEqual } from "node:crypto";
import { sha256 } from "@/lib/hash";
import { authSettings, resolvedReplayTtlMs, webhookSettings } from "@/lib/runtime/settings";

export type WebhookAuthorization = { ok: true; source: string; tenant: string } | { ok: false; status: number; error: string };

interface TenantSecret { tenant: string; secret: string }

export function verifyWebhookAuthorization(headers: Headers, rawBody?: string): WebhookAuthorization {
  const timestamp = webhookTimestampError(headers);
  if (timestamp) return timestamp;
  const settings = webhookSettings();
  const githubSignature = headers.get("x-hub-signature-256");
  if (githubSignature) return withRequestedTenant(headers, verifyVendor("github", githubSignature.replace(/^sha256=/i, ""), rawBody, "GitHub", settings.githubSecret));

  const sentrySignature = headers.get("sentry-hook-signature");
  if (sentrySignature) return withRequestedTenant(headers, verifyVendor("sentry", sentrySignature, rawBody, "Sentry", settings.sentrySecret));

  const source = normalizeSource(headers.get("x-causehound-source") ?? "generic");
  const genericSignature = headers.get("x-causehound-signature");
  if (genericSignature) {
    const secret = secretList(settings.sourceSecret(source));
    return withRequestedTenant(headers, verifyVendor(source, genericSignature.replace(/^sha256=/i, ""), rawBody, `${source} webhook`, secret.join(",")));
  }

  return withRequestedTenant(headers, verifyBearer(headers));
}

export function secretList(value: string | undefined): string[] {
  return (value ?? "").split(",").map((item) => item.trim()).filter(Boolean);
}

function verifyVendor(source: string, providedHex: string, rawBody: string | undefined, label: string, legacySecretsValue: string | undefined): WebhookAuthorization {
  const credentials = credentialResult(source);
  if (!credentials.ok) return credentials;
  const candidates = [...credentials.entries, ...secretList(legacySecretsValue).map((secret) => ({ tenant: defaultTenant(), secret }))];
  if (candidates.length === 0) return { ok: false, status: 503, error: `${label} signature verification is not configured.` };
  if (!rawBody) return { ok: false, status: 400, error: "Raw webhook body is required for signature verification." };
  const matched = [...new Set(candidates.filter((entry) => hmacMatches(rawBody, entry.secret, providedHex)).map((entry) => entry.tenant))];
  if (matched.length > 1) return { ok: false, status: 503, error: `${label} webhook credential is assigned to multiple tenants.` };
  return matched.length === 1
    ? { ok: true, source, tenant: matched[0] }
    : { ok: false, status: 401, error: `Invalid ${label} signature.` };
}

function verifyBearer(headers: Headers): WebhookAuthorization {
  const source = normalizeSource(headers.get("x-causehound-source") ?? "generic");
  const credentials = credentialResult(source);
  if (!credentials.ok) return credentials;
  const shared = secretList(webhookSettings().sharedSecret).map((secret) => ({ tenant: defaultTenant(), secret }));
  const candidates = [...credentials.entries, ...shared];
  if (candidates.length === 0) return { ok: false, status: 503, error: "Webhook ingestion is not configured." };
  const authorization = headers.get("authorization") ?? "";
  const bearer = authorization.toLowerCase().startsWith("bearer ") ? authorization.slice(7).trim() : "";
  const provided = headers.get("x-causehound-secret")?.trim() || bearer;
  if (!provided) return { ok: false, status: 401, error: "Missing webhook credential." };
  const matched = [...new Set(candidates.filter((entry) => constantEqual(provided, entry.secret)).map((entry) => entry.tenant))];
  if (matched.length > 1) return { ok: false, status: 503, error: "Webhook credential is assigned to multiple tenants." };
  return matched.length === 1
    ? { ok: true, source, tenant: matched[0] }
    : { ok: false, status: 401, error: "Invalid webhook credential." };
}

function withRequestedTenant(headers: Headers, authorization: WebhookAuthorization): WebhookAuthorization {
  if (!authorization.ok) return authorization;
  const requested = headers.get("x-causehound-tenant")?.trim();
  if (requested && requested !== authorization.tenant) {
    return { ok: false, status: 403, error: "Webhook credential is not authorized for the requested tenant." };
  }
  return authorization;
}

function credentialResult(source: string): { ok: true; entries: TenantSecret[] } | { ok: false; status: number; error: string } {
  try {
    const entries = tenantSecrets(source);
    const owners = new Map<string, string>();
    for (const entry of entries) {
      const owner = owners.get(entry.secret);
      if (owner && owner !== entry.tenant) return { ok: false, status: 503, error: "A webhook secret is assigned to multiple tenants." };
      owners.set(entry.secret, entry.tenant);
    }
    return { ok: true, entries };
  } catch {
    return { ok: false, status: 503, error: "Tenant webhook credential configuration is invalid." };
  }
}

function tenantSecrets(source: string): TenantSecret[] {
  const raw = webhookSettings().tenantSecrets;
  if (!raw) return [];
  const parsed = JSON.parse(raw) as unknown;
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("Tenant webhook secrets must be an object");
  const entries: TenantSecret[] = [];
  for (const [tenant, value] of Object.entries(parsed as Record<string, unknown>)) {
    if (!tenant.trim()) throw new Error("Tenant webhook secret tenant is required");
    if (value && typeof value === "object" && !Array.isArray(value)) {
      for (const [scope, scoped] of Object.entries(value as Record<string, unknown>)) {
        if (scope !== "*" && normalizeSource(scope) !== source) continue;
        addTenantSecrets(entries, tenant.trim(), scoped);
      }
    } else {
      addTenantSecrets(entries, tenant.trim(), value);
    }
  }
  return entries;
}

function addTenantSecrets(entries: TenantSecret[], tenant: string, value: unknown): void {
  const secrets = Array.isArray(value) ? value : [value];
  for (const secret of secrets) {
    if (typeof secret !== "string" || !secret.trim()) throw new Error("Tenant webhook secret is required");
    for (const item of secretList(secret)) entries.push({ tenant, secret: item });
  }
}

function defaultTenant(): string {
  return authSettings().tenant.trim() || "default";
}

function webhookTimestampError(headers: Headers): WebhookAuthorization | null {
  const raw = headers.get("x-causehound-timestamp")?.trim();
  if (!raw) return null;
  const parsed = /^\d+$/.test(raw) ? Number(raw) * (raw.length <= 10 ? 1_000 : 1) : Date.parse(raw);
  if (!Number.isFinite(parsed)) return { ok: false, status: 401, error: "Webhook timestamp is invalid." };
  const skew = Math.abs(Date.now() - parsed);
  if (skew > resolvedReplayTtlMs()) return { ok: false, status: 401, error: "Webhook timestamp is outside the replay window." };
  return null;
}

function hmacMatches(body: string, secret: string, providedHex: string): boolean {
  if (!/^[a-f0-9]{64}$/i.test(providedHex)) return false;
  const expected = Buffer.from(createHmac("sha256", secret).update(body).digest("hex"), "hex");
  const actual = Buffer.from(providedHex, "hex");
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

function constantEqual(provided: string, expected: string): boolean {
  return timingSafeEqual(Buffer.from(sha256(provided), "hex"), Buffer.from(sha256(expected), "hex"));
}

function normalizeSource(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9-]/g, "") || "generic";
}
