import { NextResponse } from "next/server";
import { deploymentPosture } from "@/lib/runtime/health";

export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json({ status: "ok", ...deploymentPosture() }, { headers: { "Cache-Control": "no-store" } });
}
