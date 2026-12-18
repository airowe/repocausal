import { NextResponse } from "next/server";
import { z } from "zod";
import { getSession } from "@/lib/auth/server";
import { hasRole } from "@/lib/auth/session";
import { isSameOrigin } from "@/lib/http/same-origin";
import { getQueueControl, setQueueControl } from "@/lib/jobs/control";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const BodySchema = z.object({ paused: z.boolean(), reason: z.string().max(500).optional() });

export async function GET() {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  if (!hasRole(session, "admin")) return NextResponse.json({ error: "Admin role required." }, { status: 403 });
  return NextResponse.json({ control: await getQueueControl(session.tenant) });
}

export async function PUT(request: Request) {
  if (!isSameOrigin(request)) return NextResponse.json({ error: "Origin mismatch." }, { status: 403 });
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  if (!hasRole(session, "admin")) return NextResponse.json({ error: "Admin role required." }, { status: 403 });
  const body = BodySchema.safeParse(await request.json().catch(() => null));
  if (!body.success) return NextResponse.json({ error: "paused is required." }, { status: 400 });
  return NextResponse.json({ control: await setQueueControl(body.data, session.sub, session.tenant) });
}
