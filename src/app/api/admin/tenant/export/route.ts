import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth/server";
import { hasRole } from "@/lib/auth/session";
import { getIncidentStore } from "@/lib/intake/store-factory";
import { collectAuditEntries } from "@/lib/audit/export";
import { exportTenantData } from "@/lib/tenants/data-lifecycle";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  if (!hasRole(session, "admin")) return NextResponse.json({ error: "Admin role required." }, { status: 403 });
  const store = await getIncidentStore(session.tenant);
  const bundle = await exportTenantData(session.tenant, { store });
  const audit = (await collectAuditEntries()).filter((entry) => entry.tenant === session.tenant);
  const body = JSON.stringify({ ...bundle, audit }, null, 2);
  return new NextResponse(body, { headers: { "Content-Type": "application/json", "Content-Disposition": `attachment; filename="${session.tenant}-export.json"` } });
}
