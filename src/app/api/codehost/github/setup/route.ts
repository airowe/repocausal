import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth/server";
import { hasRole } from "@/lib/auth/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const installationId = url.searchParams.get("installation_id");
  const target = installationId && /^\d+$/.test(installationId) ? `/connect?installation=${installationId}` : "/connect";
  const session = await getSession();
  if (!session) return NextResponse.redirect(new URL(`/login?next=${encodeURIComponent(target)}`, request.url));
  if (!hasRole(session, "admin")) return NextResponse.redirect(new URL("/inbox?error=forbidden", request.url));
  return NextResponse.redirect(new URL(target, request.url));
}
