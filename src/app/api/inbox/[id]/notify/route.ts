import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth/server";
import { hasRole } from "@/lib/auth/session";
import { getIncidentStore } from "@/lib/intake/store-factory";
import { dispatchNotifications, sinksFromEnvironment } from "@/lib/notifications/sinks";
import { isSameOrigin } from "@/lib/http/same-origin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  if (!isSameOrigin(request)) return NextResponse.json({ error: "Origin mismatch." }, { status: 403 });
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  if (!hasRole(session, "responder")) return NextResponse.json({ error: "Responder role required." }, { status: 403 });
  const { id } = await context.params;
  const incident = await (await getIncidentStore()).get(id, session.tenant);
  if (!incident) return NextResponse.json({ error: "Incident not found." }, { status: 404 });
  const sinks = sinksFromEnvironment();
  if (sinks.length === 0) return NextResponse.json({ error: "No notification sinks are configured." }, { status: 503 });
  const results = await dispatchNotifications({
    id: incident.id,
    title: incident.title,
    description: incident.description,
    severity: incident.severity,
    source: incident.source,
    service: incident.service,
    repositoryHint: incident.repositoryHint,
    inboxUrl: new URL(`/inbox?incident=${incident.id}`, request.url).toString()
  }, sinks);
  return NextResponse.json({ results, delivered: results.filter((item) => item.ok).length });
}
