import { timingSafeEqual } from "node:crypto";
import { sha256 } from "@/lib/hash";

export function verifyWebhookAuthorization(headers: Headers): { ok: true } | { ok: false; status: number; error: string } {
  const secret = process.env.REPOCAUSAL_WEBHOOK_SECRET;
  if (!secret) return { ok: false, status: 503, error: "Webhook ingestion is not configured." };
  const authorization = headers.get("authorization") ?? "";
  const bearer = authorization.toLowerCase().startsWith("bearer ") ? authorization.slice(7).trim() : "";
  const provided = headers.get("x-repocausal-secret")?.trim() || bearer;
  if (!provided) return { ok: false, status: 401, error: "Missing webhook credential." };
  const expected = Buffer.from(sha256(secret), "hex");
  const actual = Buffer.from(sha256(provided), "hex");
  return timingSafeEqual(expected, actual)
    ? { ok: true }
    : { ok: false, status: 401, error: "Invalid webhook credential." };
}
