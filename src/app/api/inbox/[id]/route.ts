import { NextResponse } from "next/server";
import { z } from "zod";
import { getSession } from "@/lib/auth/server";
import { hasRole } from "@/lib/auth/session";
import { getIncidentStore } from "@/lib/intake/store-factory";
import { isSameOrigin } from "@/lib/http/same-origin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const BodySchema = z.object({ status: z.enum(["triaged", "investigating", "resolved", "ignored"]).optional(), severity: z.enum(["critical", "high", "medium", "low", "info"]).optional() }).refine((value) => value.status || value.severity, "status or severity is required");

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  if (!isSameOrigin(request)) return NextResponse.json({ error: "Origin mismatch." }, { status: 403 });
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  if (!hasRole(session, "responder")) return NextResponse.json({ error: "Responder role required." }, { status: 403 });
  const body = BodySchema.safeParse(await request.json().catch(() => null));
  if (!body.success) return NextResponse.json({ error: "Invalid inbox status." }, { status: 400 });
  const { id } = await context.params;
  const store = await getIncidentStore(session.tenant);
  let incident = await store.get(id, session.tenant);
  if (!incident) return NextResponse.json({ error: "Incident not found." }, { status: 404 });
  if (body.data.status) incident = await store.updateStatus(id, body.data.status, session.sub, session.tenant);
  if (body.data.severity && "updateSeverity" in store && typeof store.updateSeverity === "function") {
    const severity = body.data.severity;
    incident = await (store as { updateSeverity: (id: string, severity: "critical" | "high" | "medium" | "low" | "info", actor: string, tenant: string) => Promise<typeof incident> }).updateSeverity(id, severity, session.sub, session.tenant);
  }
  return incident ? NextResponse.json({ incident }) : NextResponse.json({ error: "Incident update failed." }, { status: 404 });
}
