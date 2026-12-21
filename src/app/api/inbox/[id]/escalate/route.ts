import { NextResponse } from "next/server";
import { z } from "zod";
import { getSession } from "@/lib/auth/server";
import { hasRole } from "@/lib/auth/session";
import { getIncidentStore } from "@/lib/intake/store-factory";
import { isSameOrigin } from "@/lib/http/same-origin";
import { apiErrorResponse } from "@/lib/http/api-error";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const BodySchema = z.object({
  target: z.string().min(1).max(320).refine((value) => !/[\r\n]/.test(value), "target must be one line"),
  reason: z.string().max(1_000).optional()
});

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  if (!isSameOrigin(request)) return NextResponse.json({ error: "Origin mismatch." }, { status: 403 });
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  if (!hasRole(session, "responder")) return NextResponse.json({ error: "Responder role required." }, { status: 403 });
  const body = BodySchema.safeParse(await request.json().catch(() => null));
  if (!body.success) return NextResponse.json({ error: "Escalation target is required." }, { status: 400 });
  const { id } = await context.params;
  const store = await getIncidentStore(session.tenant);
  if (typeof store.escalate !== "function") return NextResponse.json({ error: "The configured store does not support incident escalation." }, { status: 501 });
  try {
    const incident = await store.escalate(id, body.data.target, body.data.reason ?? null, session.sub, session.tenant);
    return incident ? NextResponse.json({ incident }) : NextResponse.json({ error: "Incident not found." }, { status: 404 });
  } catch (error) {
    return apiErrorResponse(error, { status: 400, code: "ESCALATE_FAILED", message: "Incident escalation failed." });
  }
}
