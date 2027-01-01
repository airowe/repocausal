import { realpath } from "node:fs/promises";
import path from "node:path";
import { NextResponse } from "next/server";
import { z } from "zod";
import { AnalysisRequestSchema, type AnalysisStreamEvent } from "@/lib/contracts";
import { analyzeRepository } from "@/lib/analysis/analysis-service";
import { runInvestigation } from "@/lib/analysis/investigate";
import { isLoopbackOrigin } from "@/lib/http/same-origin";
import { isPathInside } from "@/lib/security/path-containment";
import { storageSettings } from "@/lib/runtime/settings";
import { apiErrorResponse, publicError } from "@/lib/http/api-error";
import { analysisPublicError, analysisStreamError } from "@/lib/http/analysis-error";
import { getSession } from "@/lib/auth/server";
import { hasRole } from "@/lib/auth/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 600;

const RequestSchema = AnalysisRequestSchema.extend({
  omitPath: z.string().optional(),
  offline: z.boolean().optional(),
  verifyPatch: z.boolean().optional()
});

export async function POST(request: Request) {
  const allowed = storageSettings().root;
  if (!allowed || !isLoopbackOrigin(request) ||
      !request.headers.get("content-type")?.startsWith("application/json")) {
    return NextResponse.json({ error: "Local analysis requires a loopback origin and CAUSEHOUND_ROOT." }, { status: 403 });
  }
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  if (!hasRole(session, "responder")) return NextResponse.json({ error: "Responder access required." }, { status: 403 });
  let body: z.infer<typeof RequestSchema>;
  let repositoryPath: string;
  try {
    body = RequestSchema.parse(await request.json().catch(() => null));
    let root: string;
    try {
      root = await realpath(allowed);
      repositoryPath = await realpath(path.resolve(root, body.repositoryPath));
    } catch {
      return apiErrorResponse(publicError(400, "REPOSITORY_UNAVAILABLE", "Repository path is not available inside CAUSEHOUND_ROOT."), { status: 400, code: "REPOSITORY_UNAVAILABLE", message: "Repository path is not available inside CAUSEHOUND_ROOT." });
    }
    if (!isPathInside(root, repositoryPath)) return NextResponse.json({ error: "Repository outside allowed root.", code: "REPOSITORY_OUTSIDE_ROOT" }, { status: 403 });
  } catch (error) {
    return apiErrorResponse(analysisPublicError(error) ?? error, { status: 400, code: "INVALID_ANALYSIS_REQUEST", message: "Invalid analysis request." });
  }

  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const send = (event: AnalysisStreamEvent) => controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
      void (async () => {
        try {
          if (body.runTests) {
            const result = await runInvestigation({
              repositoryPath,
              tenant: session.tenant,
              bugReport: body.bugReport,
              mode: body.mode,
              offline: body.offline,
              authorizeRemoteAnalysis: body.authorizeRemoteAnalysis,
              omitPaths: body.omitPath ? [body.omitPath] : [],
              caseId: body.caseId ?? null,
              runTests: true,
              testCommand: body.testCommand,
              fullTestCommand: body.fullTestCommand,
              setupCommand: body.setupCommand,
              cleanup: true,
              signal: request.signal,
              onProgress: (event) => send({ type: "progress", ...event })
            });
            send({ type: "result", incident: result.incident, sources: result.sources, cacheHit: result.cacheHit });
            return;
          }
          const result = await analyzeRepository({
            repositoryPath,
            tenant: session.tenant,
            bugReport: body.bugReport,
            mode: body.mode,
            offline: body.offline,
            authorizeRemoteAnalysis: body.authorizeRemoteAnalysis,
            omitPaths: body.omitPath ? [body.omitPath] : [],
            verifyPatchResult: body.verifyPatch,
            caseId: body.caseId ?? null,
            onProgress: (event) => send({ type: "progress", ...event })
          });
          send({ type: "result", incident: result.incident, sources: result.sources, cacheHit: result.cacheHit });
        } catch (error) {
          send({ type: "error", error: analysisStreamError(error) });
        } finally {
          controller.close();
        }
      })();
    }
  });
  return new Response(stream, { headers: { "Content-Type": "application/x-ndjson", "Cache-Control": "no-cache, no-transform", "X-Accel-Buffering": "no" } });
}
