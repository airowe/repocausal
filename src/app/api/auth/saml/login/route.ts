import { NextResponse } from "next/server";
import { samlClientFromEnv } from "@/lib/auth/saml-session";
import { samlConfigFromEnv } from "@/lib/auth/saml";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  const saml = samlClientFromEnv();
  const config = samlConfigFromEnv();
  if (!saml || !config?.idpSsoUrl) return NextResponse.json({ error: "SAML login is not configured." }, { status: 503 });
  const nextParam = new URL(request.url).searchParams.get("next");
  const next = nextParam && nextParam.startsWith("/") && !nextParam.startsWith("//") ? nextParam : "/inbox";
  try {
    const url = await saml.getAuthorizeUrlAsync(next, new URL(config.acsUrl).host, {});
    const response = NextResponse.redirect(url);
    response.cookies.set("repocausal_saml_next", next, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 600 });
    return response;
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "SAML request failed." }, { status: 502 });
  }
}
