import { realpath } from "node:fs/promises";
import path from "node:path";
import { NextResponse } from "next/server";
import { z } from "zod";
import { AnalysisRequestSchema } from "@/lib/contracts";
import { analyzeRepository } from "@/lib/analysis/analysis-service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

const RequestSchema = AnalysisRequestSchema.extend({
  omitPath: z.string().optional(),
  offline: z.boolean().optional(),
  verifyPatch: z.boolean().optional()
});

export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  const allowed = process.env.REPOCAUSAL_ROOT;
  if (!allowed || !origin || !/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin) ||
      new URL(origin).host !== request.headers.get("host") ||
      !request.headers.get("content-type")?.startsWith("application/json")) {
    return NextResponse.json({ error: "Local analysis requires a loopback origin and REPOCAUSAL_ROOT." }, { status: 403 });
  }
  try {
    const body = RequestSchema.parse(await request.json());
    const root = await realpath(allowed);
    const repositoryPath = await realpath(path.resolve(root, body.repositoryPath));
    const relative = path.relative(root, repositoryPath);
    if (relative.startsWith("..") || path.isAbsolute(relative)) {
      return NextResponse.json({error: "Repository outside allowed root."}, {status: 403});
    }
    const result = await analyzeRepository({
      repositoryPath,
      bugReport: body.bugReport,
      mode: body.mode,
      offline: body.offline,
      authorizeRemoteAnalysis: body.authorizeRemoteAnalysis,
      omitPaths: body.omitPath ? [body.omitPath] : [],
      verifyPatchResult: body.verifyPatch,
      caseId: body.caseId ?? null
    });
    return NextResponse.json({ incident: result.incident, sources: result.sources, cacheHit: result.cacheHit });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: "Invalid analysis request", issues: error.issues }, { status: 400 });
    }
    const message = error instanceof Error ? error.message : "Analysis failed";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
