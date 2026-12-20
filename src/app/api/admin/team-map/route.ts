import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth/server";
import { hasRole } from "@/lib/auth/session";
import { loadTeamMap, teamMapForTenant, updateTenantTeamMap } from "@/lib/auth/team-map";
import { isSameOrigin } from "@/lib/http/same-origin";
import { recordAdminChange } from "@/lib/audit/admin-audit";
import { apiErrorResponse } from "@/lib/http/api-error";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  if (!hasRole(session, "admin")) return NextResponse.json({ error: "Admin role required." }, { status: 403 });
  return NextResponse.json({ teamMap: teamMapForTenant(await loadTeamMap(), session.tenant) });
}

export async function PUT(request: Request) {
  if (!isSameOrigin(request)) return NextResponse.json({ error: "Origin mismatch." }, { status: 403 });
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  if (!hasRole(session, "admin")) return NextResponse.json({ error: "Admin role required." }, { status: 403 });
  try {
    const { teamMap } = await updateTenantTeamMap(session.tenant, await request.json());
    const audit = await recordAdminChange({ kind: "team-map-update", actor: session.sub, tenant: session.tenant, subject: "team-map", payload: teamMap });
    return NextResponse.json({ teamMap, audit });
  }
  catch (error) { return apiErrorResponse(error, { status: 400, code: "TEAM_MAP_UPDATE_FAILED", message: "Team map could not be updated." }); }
}
