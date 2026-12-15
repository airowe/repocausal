import { createHmac, timingSafeEqual } from "node:crypto";
import { sha256 } from "@/lib/hash";

export type WebhookAuthorization = { ok: true; source: "github" | "sentry" | "shared-secret" } | { ok: false; status: number; error: string };

export function verifyWebhookAuthorization(headers: Headers, rawBody?: string): WebhookAuthorization {
  const githubSignature = headers.get("x-hub-signature-256");
  if (githubSignature) {
    const secret = process.env.REPOCAUSAL_GITHUB_WEBHOOK_SECRET;
    if (!secret) return { ok: false, status: 503, error: "GitHub webhook signature verification is not configured." };
    if (!rawBody) return { ok: false, status: 400, error: "Raw webhook body is required for signature verification." };
    const [algorithm, digest] = githubSignature.split("=");
    if (algorithm !== "sha256" || !digest) return { ok: false, status: 401, error: "Invalid GitHub webhook signature format." };
    return hmacMatches(rawBody, secret, digest)
      ? { ok: true, source: "github" }
      : { ok: false, status: 401, error: "Invalid GitHub webhook signature." };
  }

  const sentrySignature = headers.get("sentry-hook-signature");
  if (sentrySignature) {
    const secret = process.env.REPOCAUSAL_SENTRY_CLIENT_SECRET;
    if (!secret) return { ok: false, status: 503, error: "Sentry webhook signature verification is not configured." };
    if (!rawBody) return { ok: false, status: 400, error: "Raw webhook body is required for signature verification." };
    return hmacMatches(rawBody, secret, sentrySignature)
      ? { ok: true, source: "sentry" }
      : { ok: false, status: 401, error: "Invalid Sentry webhook signature." };
  }

  const secret = process.env.REPOCAUSAL_WEBHOOK_SECRET;
  if (!secret) return { ok: false, status: 503, error: "Webhook ingestion is not configured." };
  const authorization = headers.get("authorization") ?? "";
  const bearer = authorization.toLowerCase().startsWith("bearer ") ? authorization.slice(7).trim() : "";
  const provided = headers.get("x-repocausal-secret")?.trim() || bearer;
  if (!provided) return { ok: false, status: 401, error: "Missing webhook credential." };
  return constantEqual(provided, secret)
    ? { ok: true, source: "shared-secret" }
    : { ok: false, status: 401, error: "Invalid webhook credential." };
}

function hmacMatches(body: string, secret: string, providedHex: string): boolean {
  if (!/^[a-f0-9]{64}$/i.test(providedHex)) return false;
  const expected = Buffer.from(createHmac("sha256", secret).update(body).digest("hex"), "hex");
  const actual = Buffer.from(providedHex, "hex");
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

function constantEqual(provided: string, expected: string): boolean {
  const left = Buffer.from(sha256(provided), "hex");
  const right = Buffer.from(sha256(expected), "hex");
  return timingSafeEqual(left, right);
}
