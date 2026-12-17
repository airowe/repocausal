import { NextResponse } from "next/server";
import { samlConfigFromEnv, samlSpMetadata } from "@/lib/auth/saml";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const config = samlConfigFromEnv();
  if (!config) return NextResponse.json({ error: "SAML service-provider metadata is not configured." }, { status: 503 });
  return new NextResponse(samlSpMetadata(config), { headers: { "Content-Type": "application/samlmetadata+xml; charset=utf-8", "Cache-Control": "no-store" } });
}
