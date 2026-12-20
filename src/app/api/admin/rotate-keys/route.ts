import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth/server";
import { hasRole } from "@/lib/auth/session";
import { getIncidentStore } from "@/lib/intake/store-factory";
import { isSameOrigin } from "@/lib/http/same-origin";
import { recordAdminChange } from "@/lib/audit/admin-audit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  if (!isSameOrigin(request)) return NextResponse.json({ error: "Origin mismatch." }, { status: 403 });
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  if (!hasRole(session, "admin")) return NextResponse.json({ error: "Admin role required." }, { status: 403 });
  const store = await getIncidentStore(session.tenant);
  if (!("rotateEncryption" in store) || typeof store.rotateEncryption !== "function") return NextResponse.json({ error: "The configured store does not support key rotation." }, { status: 501 });
  const rotated = await (store as { rotateEncryption: (tenant?: string) => Promise<number> }).rotateEncryption(session.tenant);
  const audit = await recordAdminChange({ kind: "customer-key-rotation", actor: session.sub, tenant: session.tenant, subject: "inbox-encryption", payload: { rotated } });
  return NextResponse.json({ rotated, audit });
}
