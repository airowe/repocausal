import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth/server";
import { hasRole } from "@/lib/auth/session";
import { getIncidentStore } from "@/lib/intake/store-factory";
import { dispatchNotifications, sinksFromEnvironment } from "@/lib/notifications/sinks";
import { evaluateNotificationPolicy, loadNotificationPolicy } from "@/lib/notifications/policy";
import { getTenantPolicy } from "@/lib/tenants/policy";
import { isSameOrigin } from "@/lib/http/same-origin";
import { EvidenceLedger } from "@/lib/audit/evidence-ledger";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  if (!isSameOrigin(request)) return NextResponse.json({ error: "Origin mismatch." }, { status: 403 });
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  if (!hasRole(session, "responder")) return NextResponse.json({ error: "Responder role required." }, { status: 403 });
  const { id } = await context.params;
  const incident = await (await getIncidentStore(session.tenant)).get(id, session.tenant);
  if (!incident) return NextResponse.json({ error: "Incident not found." }, { status: 404 });
  const sinks = sinksFromEnvironment();
  if (sinks.length === 0) return NextResponse.json({ error: "No notification sinks are configured." }, { status: 503 });
  const body = await request.json().catch(() => ({})) as { approved?: boolean; dryRun?: boolean };
  const notification = {
    id: incident.id,
    title: incident.title,
    description: incident.description,
    severity: incident.severity,
    source: incident.source,
    service: incident.service,
    repositoryHint: incident.repositoryHint,
    tenant: session.tenant,
    occurrences: incident.occurrences,
    inboxUrl: new URL(`/inbox?incident=${incident.id}`, request.url).toString()
  };
  const tenantPolicy = await getTenantPolicy(session.tenant);
  const decision = evaluateNotificationPolicy({ policy: tenantPolicy.notificationPolicy ?? loadNotificationPolicy(), incident: notification, availableSinkIds: sinks.map((sink) => sink.id), approved: body.approved });
  if (decision.decision === "suppress") return NextResponse.json({ decision, results: [], delivered: 0 });
  if (body.dryRun) return NextResponse.json({ decision, dryRun: true, results: [], delivered: 0 });
  if (decision.decision === "approval-required") return NextResponse.json({ decision, error: "Notification policy requires explicit approval." }, { status: 409 });
  const results = await dispatchNotifications(notification, sinks.filter((sink) => decision.sinkIds.includes(sink.id)));
  const delivered = results.filter((item) => item.ok).length;
  let auditRecorded = true;
  try {
    await new EvidenceLedger().append({ kind: "notification-delivery", actor: session.sub, tenant: session.tenant, subject: incident.id, payload: { decision, results, delivered } });
  } catch {
    auditRecorded = false;
  }
  return NextResponse.json({ decision, results, delivered, auditRecorded });
}
