import { createHmac, timingSafeEqual } from "node:crypto";
import { sha256 } from "@/lib/hash";

export type WebhookAuthorization = { ok: true; source: string } | { ok: false; status: number; error: string };

export function verifyWebhookAuthorization(headers: Headers, rawBody?: string): WebhookAuthorization {
  const githubSignature = headers.get("x-hub-signature-256");
  if (githubSignature) return verifyVendor("github", githubSignature.replace(/^sha256=/i, ""), rawBody, "GitHub", process.env.REPOCAUSAL_GITHUB_WEBHOOK_SECRET);

  const sentrySignature = headers.get("sentry-hook-signature");
  if (sentrySignature) return verifyVendor("sentry", sentrySignature, rawBody, "Sentry", process.env.REPOCAUSAL_SENTRY_CLIENT_SECRET);

  const source = normalizeSource(headers.get("x-repocausal-source") ?? "generic");
  const genericSignature = headers.get("x-repocausal-signature");
  if (genericSignature) {
    const secret = secretList(process.env[`REPOCAUSAL_${source.toUpperCase().replaceAll("-", "_")}_WEBHOOK_SECRET`]);
    return verifyVendor(source, genericSignature.replace(/^sha256=/i, ""), rawBody, `${source} webhook`, secret.join(","));
  }

  const secrets = secretList(process.env.REPOCAUSAL_WEBHOOK_SECRET);
  if (secrets.length === 0) return { ok: false, status: 503, error: "Webhook ingestion is not configured." };
  const authorization = headers.get("authorization") ?? "";
  const bearer = authorization.toLowerCase().startsWith("bearer ") ? authorization.slice(7).trim() : "";
  const provided = headers.get("x-repocausal-secret")?.trim() || bearer;
  if (!provided) return { ok: false, status: 401, error: "Missing webhook credential." };
  return secrets.some((secret) => constantEqual(provided, secret))
    ? { ok: true, source }
    : { ok: false, status: 401, error: "Invalid webhook credential." };
}

export function secretList(value: string | undefined): string[] {
  return (value ?? "").split(",").map((item) => item.trim()).filter(Boolean);
}

function verifyVendor(source: string, providedHex: string, rawBody: string | undefined, label: string, secretsValue: string | undefined): WebhookAuthorization {
  const secrets = secretList(secretsValue);
  if (secrets.length === 0) return { ok: false, status: 503, error: `${label} signature verification is not configured.` };
  if (!rawBody) return { ok: false, status: 400, error: "Raw webhook body is required for signature verification." };
  return secrets.some((secret) => hmacMatches(rawBody, secret, providedHex))
    ? { ok: true, source }
    : { ok: false, status: 401, error: `Invalid ${label} signature.` };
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
