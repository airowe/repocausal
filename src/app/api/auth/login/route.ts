import { NextResponse } from "next/server";
import { z } from "zod";
import { authenticateAccessToken, createSession, SESSION_COOKIE, SESSION_TTL_SECONDS } from "@/lib/auth/session";
import { isSameOrigin } from "@/lib/http/same-origin";
import { apiErrorResponse } from "@/lib/http/api-error";
import { checkRateLimit, clientAddress } from "@/lib/http/rate-limit";
import { sha256 } from "@/lib/hash";
import { isProduction } from "@/lib/runtime/settings";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const BodySchema = z.object({ token: z.string().min(1).max(512) });
export async function POST(request: Request) {
  if (!isSameOrigin(request)) return NextResponse.json({ error: "Origin mismatch." }, { status: 403 });
  const body = BodySchema.safeParse(await request.json().catch(() => null));
  if (!body.success) return NextResponse.json({ error: "An access token is required." }, { status: 400 });
  let limited: Awaited<ReturnType<typeof checkRateLimit>>;
  try {
    limited = await checkRateLimit(`auth-login:${clientAddress(request)}:${sha256(body.data.token).slice(0, 16)}`, 8, 60_000);
  } catch {
    return NextResponse.json({ error: "Authentication is temporarily unavailable." }, { status: 503, headers: { "Retry-After": "1" } });
  }
  if (!limited.allowed) return NextResponse.json({ error: "Too many attempts. Try again shortly." }, { status: 429, headers: { "Retry-After": String(Math.max(1, Math.ceil((limited.resetAt - Date.now()) / 1000))) } });
  const sessionIdentity = authenticateAccessToken(body.data.token);
  if (!sessionIdentity) return NextResponse.json({ error: "Invalid access token." }, { status: 401 });
  try {
    const token = createSession(sessionIdentity);
    const response = NextResponse.json({ role: sessionIdentity.role, subject: sessionIdentity.sub });
    response.cookies.set(SESSION_COOKIE, token, {
      httpOnly: true,
      sameSite: "lax",
      secure: isProduction(),
      path: "/",
      maxAge: SESSION_TTL_SECONDS
    });
    return response;
  } catch (error) { return apiErrorResponse(error, { status: 503, code: "SESSION_CONFIGURATION_FAILED", message: "Session configuration failed." }); }
}
