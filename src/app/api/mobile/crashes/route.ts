import { NextResponse } from "next/server";
import { z } from "zod";
import { verifyWebhookAuthorization } from "@/lib/intake/auth";
import { normalizeIncident } from "@/lib/intake/normalize";
import { getIncidentStore } from "@/lib/intake/store-factory";
import { ArtifactQuarantine } from "@/lib/mobile/artifact-quarantine";
import { symbolicateCrash, type CrashPlatform } from "@/lib/mobile/symbolicate";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

const MAX_BODY_BYTES = 1_000_000;
const MAX_ARTIFACT_BYTES = 10_000_000;
const CrashSchema = z.object({
  platform: z.string().optional(),
  title: z.string().optional(),
  exception: z.unknown().optional(),
  stack_trace: z.string().optional(),
  stackTrace: z.string().optional(),
  app_version: z.string().optional(),
  release: z.string().optional(),
  device: z.unknown().optional(),
  tags: z.record(z.string(), z.string()).optional(),
  artifacts: z.array(z.object({ filename: z.string(), contentBase64: z.string() })).max(10).optional()
}).passthrough();

export async function POST(request: Request) {
  if (!request.headers.get("content-type")?.includes("application/json")) return NextResponse.json({ error: "Crash payload must be JSON." }, { status: 415 });
  const raw = await request.text();
  if (Buffer.byteLength(raw, "utf8") > MAX_BODY_BYTES) return NextResponse.json({ error: "Crash payload is too large." }, { status: 413 });
  const authorization = verifyWebhookAuthorization(request.headers, raw);
  if (!authorization.ok) return NextResponse.json({ error: authorization.error }, { status: authorization.status });
  let payload: unknown;
  try { payload = JSON.parse(raw); } catch { return NextResponse.json({ error: "Crash payload is not valid JSON." }, { status: 400 }); }
  const parsed = CrashSchema.safeParse(payload);
  if (!parsed.success) return NextResponse.json({ error: "Invalid crash payload.", issues: parsed.error.issues }, { status: 400 });
  try {
    const tenant = request.headers.get("x-repocausal-tenant") ?? "default";
    const signal = normalizeIncident("crashlytics", payload);
    const stored = await (await getIncidentStore()).ingest(signal, payload, tenant);
    const quarantine = new ArtifactQuarantine();
    const artifacts = [await quarantine.ingest({ content: JSON.stringify(signal), filename: `crash-${stored.id}-signal.json`, source: "mobile-crash", mediaType: "application/json" })];
    for (const artifact of parsed.data.artifacts ?? []) {
      const content = Buffer.from(artifact.contentBase64, "base64");
      if (content.length > MAX_ARTIFACT_BYTES) throw new Error(`Artifact ${artifact.filename} exceeds the limit`);
      artifacts.push(await quarantine.ingest({ content, filename: artifact.filename, source: "mobile-crash" }));
    }
    const platform = crashPlatform(signal.platform);
    const symbolication = symbolicateCrash({ stack: signal.stackTrace ?? "", repositoryFiles: [], platform });
    return NextResponse.json({
      accepted: true,
      incidentId: stored.id,
      tenant: stored.tenant,
      severity: stored.severity,
      quarantineIds: artifacts.map((artifact) => artifact.id),
      symbolication: { platform: symbolication.platform, frames: symbolication.frames, requirements: symbolication.requirements, resolvedCount: symbolication.resolvedCount }
    }, { status: 202 });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Crash ingestion failed." }, { status: 422 });
  }
}

function crashPlatform(platform: string): CrashPlatform {
  if (platform === "ios" || platform === "android" || platform === "react-native" || platform === "flutter") return platform;
  return "unknown";
}
