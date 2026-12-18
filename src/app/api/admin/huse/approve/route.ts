import { NextResponse } from "next/server";
import { z } from "zod";
import { getSession } from "@/lib/auth/server";
import { hasRole } from "@/lib/auth/session";
import { isSameOrigin } from "@/lib/http/same-origin";
import { getJobQueue } from "@/lib/jobs/queue-factory";
import { IncidentCommander } from "@/lib/commander/incident-commander";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const BodySchema = z.object({ incidentId: z.string().min(1), tenant: z.string().min(1) });

export async function POST(request: Request) {
  if (!isSameOrigin(request)) return NextResponse.json({ error: "Origin mismatch." }, { status: 403 });
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  if (!hasRole(session, "admin")) return NextResponse.json({ error: "Admin role required." }, { status: 403 });
  const body = BodySchema.safeParse(await request.json().catch(() => null));
  if (!body.success) return NextResponse.json({ error: "incidentId and tenant are required." }, { status: 400 });
  if (body.data.tenant !== session.tenant) return NextResponse.json({ error: "Tenant mismatch." }, { status: 403 });
  const approved = await new IncidentCommander(await getJobQueue(), {}).approve(body.data.incidentId, session.sub, session.tenant);
  return approved ? NextResponse.json({ job: approved }) : NextResponse.json({ error: "No awaiting-approval job found." }, { status: 404 });
}
