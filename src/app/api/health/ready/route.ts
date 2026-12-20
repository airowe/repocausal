import { NextResponse } from "next/server";
import { readinessSnapshot } from "@/lib/runtime/health";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const snapshot = await readinessSnapshot();
  return NextResponse.json(
    { status: snapshot.ready ? "ready" : "not-ready", at: new Date().toISOString(), checks: snapshot.checks },
    { status: snapshot.ready ? 200 : 503, headers: { "Cache-Control": "no-store" } }
  );
}
