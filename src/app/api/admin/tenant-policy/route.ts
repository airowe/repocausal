import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth/server";
import { hasRole } from "@/lib/auth/session";
import { getTenantPolicy, saveTenantPolicy } from "@/lib/tenants/policy";
import { isSameOrigin } from "@/lib/http/same-origin";
import { recordAdminChange } from "@/lib/audit/admin-audit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  if (!hasRole(session, "admin")) return NextResponse.json({ error: "Admin role required." }, { status: 403 });
  return NextResponse.json({ policy: await getTenantPolicy(session.tenant) });
}

export async function PUT(request: Request) {
  if (!isSameOrigin(request)) return NextResponse.json({ error: "Origin mismatch." }, { status: 403 });
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  if (!hasRole(session, "admin")) return NextResponse.json({ error: "Admin role required." }, { status: 403 });
  try {
    const policy = await saveTenantPolicy(session.tenant, await request.json(), session.sub);
    const audit = await recordAdminChange({ kind: "tenant-policy-update", actor: session.sub, tenant: session.tenant, subject: "tenant-policy", payload: policy });
    return NextResponse.json({ policy, audit });
  }
  catch (error) { return NextResponse.json({ error: error instanceof Error ? error.message : "Invalid tenant policy." }, { status: 400 }); }
}
