import { NextResponse } from "next/server";
import { z } from "zod";
import { getSession } from "@/lib/auth/server";
import { hasRole } from "@/lib/auth/session";
import { getIncidentStore } from "@/lib/intake/store-factory";
import { isSameOrigin } from "@/lib/http/same-origin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const BodySchema = z.object({ assignee: z.string().max(320).nullable().optional(), note: z.string().max(8_000).optional(), tags: z.record(z.string(), z.string()).optional(), removeTags: z.array(z.string()).optional() }).refine((value) => value.assignee !== undefined || value.note !== undefined || value.tags !== undefined || value.removeTags !== undefined, "assignee, note or tags are required");

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  if (!isSameOrigin(request)) return NextResponse.json({ error: "Origin mismatch." }, { status: 403 });
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  if (!hasRole(session, "responder")) return NextResponse.json({ error: "Responder role required." }, { status: 403 });
  const body = BodySchema.safeParse(await request.json().catch(() => null));
  if (!body.success) return NextResponse.json({ error: "Provide an assignee or note." }, { status: 400 });
  const { id } = await context.params;
  const store = await getIncidentStore(session.tenant);
  if (!("assign" in store) || !("addNote" in store)) return NextResponse.json({ error: "The configured store does not support collaboration." }, { status: 501 });
  let incident = await store.get(id, session.tenant);
  if (!incident) return NextResponse.json({ error: "Incident not found." }, { status: 404 });
  if (body.data.assignee !== undefined) incident = await (store as { assign: (id: string, assignee: string | null, actor: string, tenant: string) => Promise<typeof incident> }).assign(id, body.data.assignee, session.sub, session.tenant);
  if (body.data.note) incident = await (store as { addNote: (id: string, note: string, actor: string, tenant: string) => Promise<typeof incident> }).addNote(id, body.data.note, session.sub, session.tenant);
  if ((body.data.tags || body.data.removeTags) && "updateTags" in store && typeof store.updateTags === "function") incident = await (store as { updateTags: (id: string, tags: Record<string, string>, remove: string[], actor: string, tenant: string) => Promise<typeof incident> }).updateTags(id, body.data.tags ?? {}, body.data.removeTags ?? [], session.sub, session.tenant);
  return incident ? NextResponse.json({ incident }) : NextResponse.json({ error: "Collaboration update failed." }, { status: 404 });
}
