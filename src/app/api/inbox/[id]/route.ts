import { NextResponse } from "next/server";
import { z } from "zod";
import { getSession } from "@/lib/auth/server";
import { hasRole } from "@/lib/auth/session";
import { getIncidentStore } from "@/lib/intake/store-factory";
import { isSameOrigin } from "@/lib/http/same-origin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const BodySchema = z.object({ status: z.enum(["triaged", "investigating", "resolved", "ignored"]) });

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  if (!isSameOrigin(request)) return NextResponse.json({ error: "Origin mismatch." }, { status: 403 });
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  if (!hasRole(session, "responder")) return NextResponse.json({ error: "Responder role required." }, { status: 403 });
  const body = BodySchema.safeParse(await request.json().catch(() => null));
  if (!body.success) return NextResponse.json({ error: "Invalid inbox status." }, { status: 400 });
  const { id } = await context.params;
  const incident = await (await getIncidentStore(session.tenant)).updateStatus(id, body.data.status, session.sub, session.tenant);
  return incident
    ? NextResponse.json({ incident })
    : NextResponse.json({ error: "Incident not found." }, { status: 404 });
}
