import { NextResponse, type NextRequest } from "next/server";
import { resolveRegionRedirect } from "@/lib/runtime/region-router";

export function proxy(request: NextRequest) {
  const decision = resolveRegionRedirect({ url: request.nextUrl, method: request.method });
  return decision ? NextResponse.redirect(decision.url, 308) : NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"]
};
