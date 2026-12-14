import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json({
    status: "ok",
    subqConfigured: Boolean(process.env.SUBQ_API_KEY),
    savantModel: process.env.SUBQ_SAVANT_MODEL ?? "subq-savant-1.4"
  });
}
