import { NextResponse } from "next/server";
import { enforceRateLimit, enforceTenantRateLimit, intakeCredentialBucket } from "@/lib/http/rate-limit";
import { verifyWebhookAuthorization } from "@/lib/intake/auth";
import { normalizeIncident } from "@/lib/intake/normalize";
import { getIncidentStore } from "@/lib/intake/store-factory";
import { loadServiceMap, resolveRepositoryHint } from "@/lib/intake/service-map";
import { createReplayGuard } from "@/lib/intake/replay-guard";
import { apiErrorResponse } from "@/lib/http/api-error";
import { sha256 } from "@/lib/hash";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

const MAX_BODY_BYTES = 1_000_000;

export async function POST(request: Request) {
  if (!request.headers.get("content-type")?.includes("application/json")) {
    return NextResponse.json({ error: "Webhook payload must be JSON." }, { status: 415 });
  }
  const declaredLength = Number(request.headers.get("content-length") ?? 0);
  if (declaredLength > MAX_BODY_BYTES) return NextResponse.json({ error: "Webhook payload is too large." }, { status: 413 });
  const raw = await request.text();
  if (Buffer.byteLength(raw, "utf8") > MAX_BODY_BYTES) return NextResponse.json({ error: "Webhook payload is too large." }, { status: 413 });
  const authorization = verifyWebhookAuthorization(request.headers, raw);
  if (!authorization.ok) {
    const limited = await enforceRateLimit(request, "webhook", "anonymous");
    if (limited) return limited;
    return NextResponse.json({ error: authorization.error }, { status: authorization.status });
  }
  const limited = await enforceRateLimit(request, "webhook", intakeCredentialBucket(request));
  if (limited) return limited;
  const tenantLimited = await enforceTenantRateLimit(authorization.tenant, "incidents");
  if (tenantLimited) return tenantLimited;
  let payload: unknown;
  try {
    payload = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: "Webhook payload is not valid JSON." }, { status: 400 });
  }
  // Delivery headers are not covered by vendor HMACs. Key on the authenticated tenant and exact body so a
  // caller cannot bypass replay protection by changing a header.
  const replayKey = `${authorization.source}:${authorization.tenant}:body:${sha256(raw)}`;
  const guard = await createReplayGuard();
  const replay = await guard.checkAndRemember(replayKey);
  if (replay.duplicate) return NextResponse.json({ error: "Duplicate webhook delivery.", expiresAt: replay.expiresAt }, { status: 409 });
  try {
    const hint = new URL(request.url).searchParams.get("source") ?? request.headers.get("x-causehound-source");
    const signal = normalizeIncident(hint, payload);
    if (!signal.repositoryHint) signal.repositoryHint = resolveRepositoryHint(signal.service, await loadServiceMap());
    const stored = await (await getIncidentStore(authorization.tenant)).ingest(signal, payload, authorization.tenant);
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
    await guard.forget(replayKey).catch(() => undefined);
    return apiErrorResponse(error, { status: 422, code: "WEBHOOK_INTAKE_FAILED", message: "Webhook payload could not be processed." });
  }
}
