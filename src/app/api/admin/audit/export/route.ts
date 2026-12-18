import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth/server";
import { hasRole } from "@/lib/auth/session";
import { auditToMarkdown, collectAuditEntries } from "@/lib/audit/export";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  if (!hasRole(session, "admin")) return NextResponse.json({ error: "Admin role required." }, { status: 403 });
  const format = new URL(request.url).searchParams.get("format") === "json" ? "json" : "markdown";
  const entries = (await collectAuditEntries()).filter((entry) => entry.tenant === session.tenant);
  const body = format === "json" ? JSON.stringify(entries, null, 2) : auditToMarkdown(entries);
  return new NextResponse(body, {
    headers: {
      "Content-Type": format === "json" ? "application/json" : "text/markdown; charset=utf-8",
      "Content-Disposition": `attachment; filename="${session.tenant}-audit.${format === "json" ? "json" : "md"}"`
    }
  });
}
