import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth/server";
import { hasRole } from "@/lib/auth/session";
import { getIncidentStore } from "@/lib/intake/store-factory";
import { apiErrorResponse } from "@/lib/http/api-error";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const DEFAULT_LIMIT = 200;
const MAX_LIMIT = 500;

export async function GET(request: Request) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  if (!hasRole(session, "viewer")) return NextResponse.json({ error: "Viewer role required." }, { status: 403 });
  const url = new URL(request.url);
  const rawOffset = Number(url.searchParams.get("offset") ?? 0);
  const rawLimit = Number(url.searchParams.get("limit") ?? DEFAULT_LIMIT);
  const offset = Number.isFinite(rawOffset) ? Math.max(0, Math.min(100_000, Math.floor(rawOffset))) : 0;
  const limit = Number.isFinite(rawLimit) ? Math.max(1, Math.min(MAX_LIMIT, Math.floor(rawLimit))) : DEFAULT_LIMIT;
  try {
    const store = await getIncidentStore(session.tenant);
    const [incidents, total] = await Promise.all([
      store.list(limit, { tenant: session.tenant, offset }),
      store.count({ tenant: session.tenant })
    ]);
    return NextResponse.json({ incidents, total, offset, limit });
  } catch (error) {
    return apiErrorResponse(error, { status: 500, code: "INBOX_LIST_FAILED", message: "Incident list could not be loaded." });
  }
}
