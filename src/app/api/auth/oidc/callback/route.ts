import { isProduction } from "@/lib/runtime/settings";
import { NextResponse, type NextRequest } from "next/server";
import { completeOidcLogin, discoverOidc, oidcConfigFromEnv } from "@/lib/auth/oidc";
import { createSession, SESSION_COOKIE, SESSION_TTL_SECONDS } from "@/lib/auth/session";
import { applyTeamMap, loadTeamMap } from "@/lib/auth/team-map";
import { apiErrorResponse } from "@/lib/http/api-error";
import { safeInternalPath } from "@/lib/auth/safe-next";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest): Promise<Response> {
  const config = oidcConfigFromEnv();
  if (!config) return NextResponse.json({ error: "OIDC is not configured." }, { status: 503 });
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const expectedState = request.cookies.get("causehound_oidc_state")?.value;
  const verifier = request.cookies.get("causehound_oidc_verifier")?.value;
  const nonce = request.cookies.get("causehound_oidc_nonce")?.value;
  const next = request.cookies.get("causehound_oidc_next")?.value ?? "/inbox";
  if (url.searchParams.get("error")) return NextResponse.json({ error: url.searchParams.get("error_description") ?? url.searchParams.get("error") }, { status: 401 });
  if (!code || !state || !expectedState || state !== expectedState || !verifier || !nonce) return NextResponse.json({ error: "Invalid OIDC state or missing code." }, { status: 400 });
  try {
    const discovery = await discoverOidc(config);
    const rawIdentity = await completeOidcLogin({ code, verifier, nonce, discovery, config });
    const identity = applyTeamMap(rawIdentity, await loadTeamMap());
    const session = createSession({ sub: identity.sub, role: identity.role, tenant: identity.tenant });
    const destination = safeInternalPath(next);
    const response = NextResponse.redirect(new URL(destination, request.url));
    response.cookies.set(SESSION_COOKIE, session, { httpOnly: true, sameSite: "lax", secure: isProduction(), path: "/", maxAge: SESSION_TTL_SECONDS });
    for (const name of ["causehound_oidc_state", "causehound_oidc_verifier", "causehound_oidc_nonce", "causehound_oidc_next"]) response.cookies.set(name, "", { path: "/", maxAge: 0 });
    return response;
  } catch (error) { return apiErrorResponse(error, { status: 502, code: "OIDC_CALLBACK_FAILED", message: "OIDC login could not be completed." }); }
}
