import { promises as fs } from "node:fs";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getSession } from "@/lib/auth/server";
import { hasRole } from "@/lib/auth/session";
import { isSameOrigin } from "@/lib/http/same-origin";
import { getJobQueue } from "@/lib/jobs/queue-factory";
import { IncidentCommander } from "@/lib/commander/incident-commander";
import { resolveContainedPath } from "@/lib/security/path-containment";
import { storageSettings } from "@/lib/runtime/settings";
import { recordAdminChange } from "@/lib/audit/admin-audit";
import { apiErrorResponse, publicError } from "@/lib/http/api-error";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const BodySchema = z.object({
  incidentId: z.string().min(1).max(200),
  tenant: z.string().min(1).optional(),
  analysisPath: z.string().min(1).max(500).optional()
});

export async function POST(request: Request) {
  if (!isSameOrigin(request)) return NextResponse.json({ error: "Origin mismatch." }, { status: 403 });
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  if (!hasRole(session, "admin")) return NextResponse.json({ error: "Admin role required." }, { status: 403 });
  const body = BodySchema.safeParse(await request.json().catch(() => null));
  if (!body.success) return NextResponse.json({ error: "incidentId is required." }, { status: 400 });
  if (body.data.tenant && body.data.tenant !== session.tenant) return NextResponse.json({ error: "Tenant mismatch." }, { status: 403 });
  try {
    let analysisPath: string | null = null;
    if (body.data.analysisPath) {
      const root = storageSettings().root;
      if (!root) throw publicError(400, "CAUSEHOUND_ROOT_REQUIRED", "CAUSEHOUND_ROOT is required to authorize an analysis path.");
      try {
        analysisPath = await resolveContainedPath(root, body.data.analysisPath, "Analysis path");
      } catch {
        throw publicError(400, "ANALYSIS_PATH_INVALID", "Analysis path must resolve inside CAUSEHOUND_ROOT.");
      }
      const stat = await fs.stat(/* turbopackIgnore: true */ analysisPath);
      if (!stat.isFile()) throw publicError(400, "ANALYSIS_PATH_INVALID", "Analysis path is not a file.");
    }
    const job = await new IncidentCommander(await getJobQueue(), {}).start({
      tenant: session.tenant,
      incidentId: body.data.incidentId,
      data: analysisPath ? { analysisPath } : {}
    });
    const audit = await recordAdminChange({
      kind: "huse-start",
      actor: session.sub,
      tenant: session.tenant,
      subject: body.data.incidentId,
      payload: { jobId: job.id, analysisPath }
    });
    return NextResponse.json({ job, audit });
  } catch (error) {
    return apiErrorResponse(error, { status: 400, code: "HUSE_START_FAILED", message: "Huse job could not be started." });
  }
}
