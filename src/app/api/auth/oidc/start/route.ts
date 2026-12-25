import { isProduction } from "@/lib/runtime/settings";
import { NextResponse } from "next/server";
import { createOidcAuthorization, discoverOidc, oidcConfigFromEnv } from "@/lib/auth/oidc";
import { apiErrorResponse } from "@/lib/http/api-error";
import { safeInternalPath } from "@/lib/auth/safe-next";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  const config = oidcConfigFromEnv();
  if (!config) return NextResponse.json({ error: "OIDC is not configured." }, { status: 503 });
  try {
    const discovery = await discoverOidc(config);
    const flow = createOidcAuthorization({ discovery, config });
    const nextParam = new URL(request.url).searchParams.get("next");
    const next = safeInternalPath(nextParam ?? undefined);
    const response = NextResponse.redirect(flow.url);
    const secure = isProduction();
    response.cookies.set("causehound_oidc_state", flow.state, { httpOnly: true, sameSite: "lax", secure, path: "/", maxAge: 600 });
    response.cookies.set("causehound_oidc_verifier", flow.verifier, { httpOnly: true, sameSite: "lax", secure, path: "/", maxAge: 600 });
    response.cookies.set("causehound_oidc_nonce", flow.nonce, { httpOnly: true, sameSite: "lax", secure, path: "/", maxAge: 600 });
    response.cookies.set("causehound_oidc_next", next, { httpOnly: true, sameSite: "lax", secure, path: "/", maxAge: 600 });
    return response;
  } catch (error) { return apiErrorResponse(error, { status: 502, code: "OIDC_START_FAILED", message: "OIDC login could not be started." }); }
}
