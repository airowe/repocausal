import { NextResponse } from "next/server";
import { SESSION_COOKIE } from "@/lib/auth/session";
import { getSession, getSessionToken } from "@/lib/auth/server";
import { revokeSession } from "@/lib/auth/revocation";
import { buildOidcLogoutUrl, discoverOidc, oidcConfigFromEnv } from "@/lib/auth/oidc";
import { isSameOrigin } from "@/lib/http/same-origin";

export async function POST(request: Request) {
  if (!isSameOrigin(request)) return NextResponse.json({ error: "Origin mismatch." }, { status: 403 });
  const body = await request.json().catch(() => ({})) as { federated?: boolean };
  const session = await getSession();
  const token = await getSessionToken();
  if (session && token) await revokeSession(token, session.exp, session.tenant);
  const response = NextResponse.json({ ok: true, redirectUrl: null as string | null });
  response.cookies.set(SESSION_COOKIE, "", { httpOnly: true, sameSite: "lax", path: "/", maxAge: 0 });
  const config = oidcConfigFromEnv();
  if (body.federated && config) {
    try {
      const discovery = await discoverOidc(config);
      const redirectUrl = buildOidcLogoutUrl(config, discovery, new URL("/login", request.url).toString());
      if (redirectUrl) return NextResponse.json({ ok: true, redirectUrl }, { headers: response.headers });
    } catch { /* local logout still succeeds */ }
  }
  return response;
}
