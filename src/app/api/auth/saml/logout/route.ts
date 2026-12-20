import { NextResponse } from "next/server";
import type { Profile } from "@node-saml/node-saml";
import { getSession, getSessionToken } from "@/lib/auth/server";
import { samlClientFromEnv } from "@/lib/auth/saml-session";
import { SESSION_COOKIE } from "@/lib/auth/session";
import { samlLogoutProfile } from "@/lib/auth/saml-logout";
import { revokeSession } from "@/lib/auth/revocation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  const session = await getSession();
  if (!session) return NextResponse.redirect(new URL("/login", request.url));
  const token = await getSessionToken();
  if (token) await revokeSession(token, session.exp, session.tenant);
  const saml = samlClientFromEnv();
  if (!saml) return NextResponse.redirect(new URL("/login", request.url));
  try {
    const url = await saml.getLogoutUrlAsync(samlLogoutProfile(session) as Profile, "/login", {});
    const response = NextResponse.redirect(url);
    response.cookies.set(SESSION_COOKIE, "", { httpOnly: true, sameSite: "lax", path: "/", maxAge: 0 });
    return response;
  } catch {
    const response = NextResponse.redirect(new URL("/login", request.url));
    response.cookies.set(SESSION_COOKIE, "", { httpOnly: true, sameSite: "lax", path: "/", maxAge: 0 });
    return response;
  }
}
