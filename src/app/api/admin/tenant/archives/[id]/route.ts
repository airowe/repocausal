import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth/server";
import { hasRole } from "@/lib/auth/session";
import { getIncidentStore } from "@/lib/intake/store-factory";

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
