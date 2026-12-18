import { NextResponse } from "next/server";
import { enforceRateLimit, enforceTenantRateLimit } from "@/lib/http/rate-limit";
import { verifyWebhookAuthorization } from "@/lib/intake/auth";
import { normalizeIncident } from "@/lib/intake/normalize";
import { getIncidentStore } from "@/lib/intake/store-factory";
import { loadServiceMap, resolveRepositoryHint } from "@/lib/intake/service-map";
import { FileReplayGuard } from "@/lib/intake/replay-guard";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

const MAX_BODY_BYTES = 1_000_000;

export async function POST(request: Request) {
  const limited = await enforceRateLimit(request, "webhook");
  if (limited) return limited;
  if (!request.headers.get("content-type")?.includes("application/json")) {
    return NextResponse.json({ error: "Webhook payload must be JSON." }, { status: 415 });
  }
  const declaredLength = Number(request.headers.get("content-length") ?? 0);
  if (declaredLength > MAX_BODY_BYTES) return NextResponse.json({ error: "Webhook payload is too large." }, { status: 413 });
  const raw = await request.text();
  if (Buffer.byteLength(raw, "utf8") > MAX_BODY_BYTES) return NextResponse.json({ error: "Webhook payload is too large." }, { status: 413 });
  const authorization = verifyWebhookAuthorization(request.headers, raw);
  if (!authorization.ok) return NextResponse.json({ error: authorization.error }, { status: authorization.status });
  const deliveryKey = request.headers.get("x-github-delivery")
    ?? request.headers.get("x-repocausal-delivery")
    ?? (request.headers.get("request-id") ? `sentry:${request.headers.get("request-id")}` : null);
  if (deliveryKey) {
    const replay = await new FileReplayGuard().checkAndRemember(`${authorization.source}:${deliveryKey}`);
    if (replay.duplicate) return NextResponse.json({ error: "Duplicate webhook delivery.", expiresAt: replay.expiresAt }, { status: 409 });
  }
  let payload: unknown;
  try {
    payload = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: "Webhook payload is not valid JSON." }, { status: 400 });
  }
  try {
    const hint = new URL(request.url).searchParams.get("source") ?? request.headers.get("x-repocausal-source");
    const signal = normalizeIncident(hint, payload);
    if (!signal.repositoryHint) signal.repositoryHint = resolveRepositoryHint(signal.service, await loadServiceMap());
    const tenant = request.headers.get("x-repocausal-tenant") ?? "default";
    const tenantLimited = await enforceTenantRateLimit(tenant, "incidents");
    if (tenantLimited) return tenantLimited;
    const stored = await (await getIncidentStore(tenant)).ingest(signal, payload, tenant);
    return NextResponse.json({
      accepted: true,
      incidentId: stored.id,
      source: stored.source,
      severity: stored.severity,
      occurrences: stored.occurrences,
      triage: stored.triage,
      inboxUrl: `/inbox?incident=${stored.id}`
    }, { status: stored.occurrences > 1 ? 200 : 202 });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Webhook normalization failed." }, { status: 422 });
  }
}
