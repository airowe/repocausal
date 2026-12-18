import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth/server";
import { hasRole } from "@/lib/auth/session";
import { isSameOrigin } from "@/lib/http/same-origin";
import { getJobQueue } from "@/lib/jobs/queue-factory";
import { cancelJob } from "@/lib/jobs/cancel";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  if (!isSameOrigin(request)) return NextResponse.json({ error: "Origin mismatch." }, { status: 403 });
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  if (!hasRole(session, "admin")) return NextResponse.json({ error: "Admin role required." }, { status: 403 });
  const { id } = await context.params;
  const job = await cancelJob(await getJobQueue(), id, session.sub, session.tenant);
  return job ? NextResponse.json({ job }) : NextResponse.json({ error: "Job is not cancellable for this tenant." }, { status: 404 });
}
