import { NextResponse } from "next/server";
import { z } from "zod";
import { authenticateAccessToken, createSession, SESSION_COOKIE, SESSION_TTL_SECONDS } from "@/lib/auth/session";
import { isSameOrigin } from "@/lib/http/same-origin";
import { apiErrorResponse } from "@/lib/http/api-error";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const BodySchema = z.object({ token: z.string().min(1).max(512) });
const attempts = new Map<string, { count: number; resetAt: number }>();

export async function POST(request: Request) {
  if (!isSameOrigin(request)) return NextResponse.json({ error: "Origin mismatch." }, { status: 403 });
  const body = BodySchema.safeParse(await request.json().catch(() => null));
  if (!body.success) return NextResponse.json({ error: "An access token is required." }, { status: 400 });
  const identity = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
  const now = Date.now();
  const window = attempts.get(identity);
  if (!window || window.resetAt <= now) attempts.set(identity, { count: 1, resetAt: now + 60_000 });
  else if (window.count >= 8) return NextResponse.json({ error: "Too many attempts. Try again shortly." }, { status: 429 });
  else window.count += 1;
  const sessionIdentity = authenticateAccessToken(body.data.token);
  if (!sessionIdentity) return NextResponse.json({ error: "Invalid access token." }, { status: 401 });
  try {
    const token = createSession(sessionIdentity);
    const response = NextResponse.json({ role: sessionIdentity.role, subject: sessionIdentity.sub });
    response.cookies.set(SESSION_COOKIE, token, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: SESSION_TTL_SECONDS
    });
    return response;
  } catch (error) { return apiErrorResponse(error, { status: 503, code: "SESSION_CONFIGURATION_FAILED", message: "Session configuration failed." }); }
}
