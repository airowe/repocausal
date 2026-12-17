import { NextResponse } from "next/server";
import { z } from "zod";
import { getSession } from "@/lib/auth/server";
import { hasRole } from "@/lib/auth/session";
import { getIncidentStore } from "@/lib/intake/store-factory";
import { isSameOrigin } from "@/lib/http/same-origin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const BodySchema = z.object({ sourceId: z.string().regex(/^[a-f0-9]{16}$/), targetId: z.string().regex(/^[a-f0-9]{16}$/) });

export async function POST(request: Request) {
  if (!isSameOrigin(request)) return NextResponse.json({ error: "Origin mismatch." }, { status: 403 });
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  if (!hasRole(session, "responder")) return NextResponse.json({ error: "Responder role required." }, { status: 403 });
  const body = BodySchema.safeParse(await request.json().catch(() => null));
  if (!body.success) return NextResponse.json({ error: "Valid sourceId and targetId are required." }, { status: 400 });
  const store = await getIncidentStore(session.tenant);
  const incident = await store.merge(body.data.sourceId, body.data.targetId, session.sub, session.tenant);
  const source = incident ? await store.get(body.data.sourceId, session.tenant) : null;
  return incident ? NextResponse.json({ incident, source }) : NextResponse.json({ error: "Incident merge failed." }, { status: 404 });
}
