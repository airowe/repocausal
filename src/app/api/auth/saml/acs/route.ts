import { isProduction } from "@/lib/runtime/settings";
import { NextResponse, type NextRequest } from "next/server";
import { createSession, SESSION_COOKIE, SESSION_TTL_SECONDS } from "@/lib/auth/session";
import { samlClientFromEnv, samlIdentity } from "@/lib/auth/saml-session";
import { loadTeamMap } from "@/lib/auth/team-map";
import { apiErrorResponse } from "@/lib/http/api-error";
import { safeInternalPath } from "@/lib/auth/safe-next";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest): Promise<Response> {
  const saml = samlClientFromEnv();
  if (!saml) return NextResponse.json({ error: "SAML login is not configured." }, { status: 503 });
  const form = await request.formData().catch(() => null);
  const response = form?.get("SAMLResponse");
  if (typeof response !== "string") return NextResponse.json({ error: "Missing SAMLResponse." }, { status: 400 });
  const nextCookie = request.cookies.get("causehound_saml_next")?.value;
  if (!nextCookie) return NextResponse.json({ error: "SAML login was not started." }, { status: 400 });
  try {
    const validated = await saml.validatePostResponseAsync({ SAMLResponse: response });
    if (!validated.profile) return NextResponse.json({ error: "SAML profile was not returned." }, { status: 401 });
    const identity = samlIdentity(validated.profile, await loadTeamMap());
    const session = createSession({ sub: identity.sub, role: identity.role, tenant: identity.tenant, samlNameId: validated.profile.nameID, ...(validated.profile.sessionIndex ? { samlSessionIndex: validated.profile.sessionIndex } : {}) });
    const destination = safeInternalPath(nextCookie);
    const redirect = NextResponse.redirect(new URL(destination, request.url));
    redirect.cookies.set(SESSION_COOKIE, session, { httpOnly: true, sameSite: "lax", secure: isProduction(), path: "/", maxAge: SESSION_TTL_SECONDS });
    redirect.cookies.set("causehound_saml_next", "", { path: "/", maxAge: 0 });
    return redirect;
  } catch (error) { return apiErrorResponse(error, { status: 401, code: "SAML_ASSERTION_INVALID", message: "SAML assertion validation failed." }); }
}
