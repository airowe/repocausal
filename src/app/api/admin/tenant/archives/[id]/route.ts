import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth/server";
import { hasRole } from "@/lib/auth/session";
import { getIncidentStore } from "@/lib/intake/store-factory";
import { isSameOrigin } from "@/lib/http/same-origin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  if (!hasRole(session, "admin")) return NextResponse.json({ error: "Admin role required." }, { status: 403 });
  const store = await getIncidentStore(session.tenant);
  if (!("getTenantArchive" in store) || typeof store.getTenantArchive !== "function") return NextResponse.json({ error: "The configured store does not support tenant archives." }, { status: 501 });
  const { id } = await context.params;
  const archive = await (store as { getTenantArchive: (id: string, tenant: string) => Promise<unknown | null> }).getTenantArchive(id, session.tenant);
  if (!archive) return NextResponse.json({ error: "Tenant archive not found." }, { status: 404 });
  return new NextResponse(JSON.stringify(archive, null, 2), { headers: { "Content-Type": "application/json", "Content-Disposition": `attachment; filename="${session.tenant}-archive-${id.replace(/[^a-zA-Z0-9._-]/g, "_")}.json"` } });
}

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  if (!isSameOrigin(request)) return NextResponse.json({ error: "Origin mismatch." }, { status: 403 });
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  if (!hasRole(session, "admin")) return NextResponse.json({ error: "Admin role required." }, { status: 403 });
  const store = await getIncidentStore(session.tenant);
  if (!("restoreTenantArchive" in store) || typeof store.restoreTenantArchive !== "function") return NextResponse.json({ error: "The configured store does not support tenant restoration." }, { status: 501 });
  const { id } = await context.params;
  const result = await (store as { restoreTenantArchive: (id: string, tenant: string, actor: string) => Promise<{ restored: number; skipped: number } | null> }).restoreTenantArchive(id, session.tenant, session.sub);
  return result ? NextResponse.json(result) : NextResponse.json({ error: "Tenant archive not found." }, { status: 404 });
}
