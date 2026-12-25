import { isProduction } from "@/lib/runtime/settings";
import { NextResponse } from "next/server";
import { samlClientFromEnv } from "@/lib/auth/saml-session";
import { samlConfigFromEnv } from "@/lib/auth/saml";
import { apiErrorResponse } from "@/lib/http/api-error";
import { safeInternalPath } from "@/lib/auth/safe-next";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  const saml = samlClientFromEnv();
  const config = samlConfigFromEnv();
  if (!saml || !config?.idpSsoUrl) return NextResponse.json({ error: "SAML login is not configured." }, { status: 503 });
  const nextParam = new URL(request.url).searchParams.get("next");
  const next = safeInternalPath(nextParam ?? undefined);
  try {
    const url = await saml.getAuthorizeUrlAsync(next, new URL(config.acsUrl).host, {});
    const response = NextResponse.redirect(url);
    response.cookies.set("causehound_saml_next", next, { httpOnly: true, sameSite: "lax", secure: isProduction(), path: "/", maxAge: 600 });
    return response;
  } catch (error) { return apiErrorResponse(error, { status: 502, code: "SAML_LOGIN_FAILED", message: "SAML login could not be started." }); }
}
