import { NextResponse } from "next/server";
import { z } from "zod";
import { getSession } from "@/lib/auth/server";
import { hasRole } from "@/lib/auth/session";
import { getIncidentStore } from "@/lib/intake/store-factory";
import { isSameOrigin } from "@/lib/http/same-origin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const BodySchema = z.object({ eventIds: z.array(z.string()).min(1) });

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  if (!isSameOrigin(request)) return NextResponse.json({ error: "Origin mismatch." }, { status: 403 });
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  if (!hasRole(session, "responder")) return NextResponse.json({ error: "Responder role required." }, { status: 403 });
  const body = BodySchema.safeParse(await request.json().catch(() => null));
  if (!body.success) return NextResponse.json({ error: "eventIds are required." }, { status: 400 });
  const { id } = await context.params;
  const store = await getIncidentStore(session.tenant);
  if (!("split" in store) || typeof store.split !== "function") return NextResponse.json({ error: "The configured store does not support splitting." }, { status: 501 });
  const incident = await (store as { split: (id: string, eventIds: string[], actor: string, tenant: string) => ReturnType<import("@/lib/intake/store").IncidentInbox["split"]> }).split(id, body.data.eventIds, session.sub, session.tenant);
  const source = incident ? await store.get(id, session.tenant) : null;
  return incident ? NextResponse.json({ incident, source }) : NextResponse.json({ error: "Incident split failed." }, { status: 404 });
}
