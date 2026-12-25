import { NextResponse } from "next/server";
import { authorizedDebugPath } from "@/lib/mobile/debug-paths";
import { symbolicateAppleAddresses } from "@/lib/mobile/apple-symbolication";
import { symbolicateFlutterStack } from "@/lib/mobile/flutter-symbolication";
import { enforceRateLimit, enforceTenantRateLimit, intakeCredentialBucket } from "@/lib/http/rate-limit";
import { z } from "zod";
import { verifyWebhookAuthorization } from "@/lib/intake/auth";
import { normalizeIncident } from "@/lib/intake/normalize";
import { getIncidentStore } from "@/lib/intake/store-factory";
import { ArtifactQuarantine } from "@/lib/mobile/artifact-quarantine";
import { symbolicateCrash, type CrashPlatform } from "@/lib/mobile/symbolicate";
import { apiErrorResponse, publicError } from "@/lib/http/api-error";
import { createReplayGuard } from "@/lib/intake/replay-guard";
import { sha256 } from "@/lib/hash";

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
  artifacts: z.array(z.object({ filename: z.string(), contentBase64: z.string() })).max(10).optional(),
  symbol_binary: z.string().optional(),
  load_address: z.string().optional(),
  architecture: z.string().optional(),
  flutter_symbols: z.string().optional()
}).passthrough();

export async function POST(request: Request) {
  if (!request.headers.get("content-type")?.includes("application/json")) return NextResponse.json({ error: "Crash payload must be JSON." }, { status: 415 });
  const raw = await request.text();
  if (Buffer.byteLength(raw, "utf8") > MAX_BODY_BYTES) return NextResponse.json({ error: "Crash payload is too large." }, { status: 413 });
  const authorization = verifyWebhookAuthorization(request.headers, raw);
  if (!authorization.ok) {
    const limited = await enforceRateLimit(request, "webhook", "anonymous");
    if (limited) return limited;
    return NextResponse.json({ error: authorization.error }, { status: authorization.status });
  }
  const limited = await enforceRateLimit(request, "webhook", intakeCredentialBucket(request));
  if (limited) return limited;
  const tenant = authorization.tenant;
  const tenantLimited = await enforceTenantRateLimit(tenant, "mobile-crashes");
  if (tenantLimited) return tenantLimited;
  let payload: unknown;
  try { payload = JSON.parse(raw); } catch { return NextResponse.json({ error: "Crash payload is not valid JSON." }, { status: 400 }); }
  const parsed = CrashSchema.safeParse(payload);
  if (!parsed.success) return NextResponse.json({ error: "Invalid crash payload.", issues: parsed.error.issues }, { status: 400 });
  const replayKey = `mobile-crash:${authorization.tenant}:body:${sha256(raw)}`;
  const guard = await createReplayGuard();
  const replay = await guard.checkAndRemember(replayKey);
  if (replay.duplicate) return NextResponse.json({ error: "Duplicate mobile crash delivery.", expiresAt: replay.expiresAt }, { status: 409 });
  try {
    const signal = normalizeIncident("crashlytics", payload);
    const stored = await (await getIncidentStore(tenant)).ingest(signal, payload, tenant);
    const quarantine = new ArtifactQuarantine();
    const artifacts = [await quarantine.ingest({ content: JSON.stringify(signal), filename: `crash-${stored.id}-signal.json`, source: "mobile-crash", mediaType: "application/json", labels: { tenant: stored.tenant, kind: "crash-signal" } })];
    for (const artifact of parsed.data.artifacts ?? []) {
      const content = Buffer.from(artifact.contentBase64, "base64");
      if (content.length > MAX_ARTIFACT_BYTES) throw publicError(413, "ARTIFACT_TOO_LARGE", `Artifact ${artifact.filename} exceeds the limit.`);
      artifacts.push(await quarantine.ingest({ content, filename: artifact.filename, source: "mobile-crash", labels: { tenant: stored.tenant, kind: "crash-artifact" } }));
    }
    const platform = crashPlatform(signal.platform);
    const debugArtifacts = (await quarantine.list({ labels: { tenant: stored.tenant, platform: stored.platform } }))
      .filter((artifact) => !stored.release || artifact.labels.release === stored.release);
    const proguardArtifact = debugArtifacts.find((artifact) => artifact.labels.kind === "proguard");
    const sourceMapArtifact = debugArtifacts.find((artifact) => artifact.labels.kind === "hermes-map") ?? debugArtifacts.find((artifact) => artifact.labels.kind === "source-map");
    const [proguardMapping, sourceMap] = await Promise.all([
      proguardArtifact ? quarantine.readText(proguardArtifact.id, stored.tenant, 8_000_000) : Promise.resolve(null),
      sourceMapArtifact ? quarantine.readText(sourceMapArtifact.id, stored.tenant, 8_000_000) : Promise.resolve(null)
    ]);
    const symbolication = symbolicateCrash({ stack: signal.stackTrace ?? "", repositoryFiles: [], platform, proguardMapping: proguardMapping ?? undefined, sourceMap: sourceMap ?? undefined });
    const artifactKinds = [...new Set(debugArtifacts.map((artifact) => artifact.labels.kind).filter(Boolean))];
    const requirements = symbolication.requirements.map((requirement) => ({ ...requirement, present: requirement.present || artifactKinds.includes(artifactKind(requirement.name, platform)) }));
    let appleSymbols = null;
    let flutterSymbols = null;
    if (platform === "ios" && (parsed.data.symbol_binary || parsed.data.load_address || parsed.data.architecture)) {
      if (!parsed.data.symbol_binary || !parsed.data.load_address || !parsed.data.architecture) throw publicError(400, "IOS_SYMBOL_INPUT_REQUIRED", "iOS native symbolication requires symbol_binary, load_address and architecture together.");
      const addresses = symbolication.frames.flatMap((frame) => frame.address ? [frame.address] : []);
      if (addresses.length > 0) appleSymbols = await symbolicateAppleAddresses({ binaryPath: await authorizedDebugPath(parsed.data.symbol_binary), architecture: parsed.data.architecture, loadAddress: parsed.data.load_address, addresses });
    }
    if (platform === "flutter" && parsed.data.flutter_symbols) {
      flutterSymbols = await symbolicateFlutterStack({ stack: signal.stackTrace ?? "", symbolsPath: await authorizedDebugPath(parsed.data.flutter_symbols) });
    }
    return NextResponse.json({
      accepted: true,
      incidentId: stored.id,
      tenant: stored.tenant,
      severity: stored.severity,
      quarantineIds: artifacts.map((artifact) => artifact.id),
      availableDebugArtifacts: artifactKinds,
      appleSymbols,
      flutterSymbols,
      symbolication: { platform: symbolication.platform, frames: symbolication.frames, requirements, resolvedCount: symbolication.resolvedCount }
    }, { status: 202 });
  } catch (error) {
    await guard.forget(replayKey).catch(() => undefined);
    return apiErrorResponse(error, { status: 422, code: "CRASH_INGESTION_FAILED", message: "Crash payload could not be processed." });
  }
}

function artifactKind(requirement: string, platform: CrashPlatform): string {
  if (/dSYM/i.test(requirement) || platform === "ios") return "dsym";
  if (/ProGuard/i.test(requirement) || platform === "android") return "proguard";
  if (/Hermes/i.test(requirement) || platform === "react-native") return "hermes-map";
  if (/Flutter/i.test(requirement) || platform === "flutter") return "flutter-symbols";
  return "source-map";
}

function crashPlatform(platform: string): CrashPlatform {
  if (platform === "ios" || platform === "android" || platform === "react-native" || platform === "flutter") return platform;
  return "unknown";
}
