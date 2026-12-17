import { NextResponse } from "next/server";
import { z } from "zod";
import { getSession } from "@/lib/auth/server";
import { hasRole } from "@/lib/auth/session";
import { getIncidentStore } from "@/lib/intake/store-factory";
import { isSameOrigin } from "@/lib/http/same-origin";
import { recordAdminChange } from "@/lib/audit/admin-audit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const BodySchema = z.object({ confirm: z.string() });

export async function DELETE(request: Request) {
  if (!isSameOrigin(request)) return NextResponse.json({ error: "Origin mismatch." }, { status: 403 });
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  if (!hasRole(session, "admin")) return NextResponse.json({ error: "Admin role required." }, { status: 403 });
  const body = BodySchema.safeParse(await request.json().catch(() => null));
  if (!body.success || body.data.confirm !== session.tenant) return NextResponse.json({ error: "Type the tenant name exactly to confirm deletion." }, { status: 400 });
  const store = await getIncidentStore(session.tenant);
  if (!("deleteTenant" in store) || typeof store.deleteTenant !== "function") return NextResponse.json({ error: "The configured store does not support tenant deletion." }, { status: 501 });
  const result = await (store as { deleteTenant: (tenant: string, actor: string) => Promise<{ deleted: number; archivePath: string | null }> }).deleteTenant(session.tenant, session.sub);
  const audit = await recordAdminChange({ kind: "tenant-deletion", actor: session.sub, tenant: session.tenant, subject: "tenant-data", payload: result });
  return NextResponse.json({ ...result, audit });
}
