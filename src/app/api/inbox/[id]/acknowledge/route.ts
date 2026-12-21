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
  assignee: z.string().max(320).refine((value) => !/[\r\n]/.test(value), "assignee must be one line").nullable().optional()
});

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  if (!isSameOrigin(request)) return NextResponse.json({ error: "Origin mismatch." }, { status: 403 });
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  if (!hasRole(session, "responder")) return NextResponse.json({ error: "Responder role required." }, { status: 403 });
  const text = await request.text();
  let payload: unknown = {};
  if (text.trim()) {
    try { payload = JSON.parse(text); } catch { return NextResponse.json({ error: "Invalid acknowledge request." }, { status: 400 }); }
  }
  const body = BodySchema.safeParse(payload);
  if (!body.success) return NextResponse.json({ error: "Invalid acknowledge request.", issues: body.error.issues }, { status: 400 });
  const { id } = await context.params;
  const store = await getIncidentStore(session.tenant);
  if (typeof store.acknowledge !== "function") return NextResponse.json({ error: "The configured store does not support incident acknowledgement." }, { status: 501 });
  try {
    const incident = await store.acknowledge(id, session.sub, session.tenant, body.data.assignee);
    return incident ? NextResponse.json({ incident }) : NextResponse.json({ error: "Incident not found." }, { status: 404 });
  } catch (error) {
    return apiErrorResponse(error, { status: 400, code: "ACKNOWLEDGE_FAILED", message: "Incident acknowledgement failed." });
  }
}
