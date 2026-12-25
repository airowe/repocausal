import { NextResponse } from "next/server";
import { enforceRateLimit, intakeCredentialBucket } from "@/lib/http/rate-limit";
import { z } from "zod";
import { verifyWebhookAuthorization } from "@/lib/intake/auth";
import { ArtifactQuarantine } from "@/lib/mobile/artifact-quarantine";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

const MAX_BODY_BYTES = 15_000_000;
const MAX_ARTIFACT_BYTES = 10_000_000;
const ArtifactSchema = z.object({
  platform: z.enum(["ios", "android", "react-native", "flutter"]),
  kind: z.enum(["source-map", "hermes-map", "proguard", "dsym", "flutter-symbols", "other"]),
  release: z.string().min(1).max(200),
  build: z.string().max(200).optional(),
  filename: z.string().min(1).max(180),
  contentBase64: z.string().min(1),
  mediaType: z.string().max(120).optional()
});

export async function POST(request: Request) {
  if (!request.headers.get("content-type")?.includes("application/json")) return NextResponse.json({ error: "Debug artifact payload must be JSON." }, { status: 415 });
  const raw = await request.text();
  if (Buffer.byteLength(raw, "utf8") > MAX_BODY_BYTES) return NextResponse.json({ error: "Debug artifact payload is too large." }, { status: 413 });
  const authorization = verifyWebhookAuthorization(request.headers, raw);
  if (!authorization.ok) {
    const limited = await enforceRateLimit(request, "webhook", "anonymous");
    if (limited) return limited;
    return NextResponse.json({ error: authorization.error }, { status: authorization.status });
  }
  const limited = await enforceRateLimit(request, "webhook", intakeCredentialBucket(request));
  if (limited) return limited;
  let payload: unknown;
  try { payload = JSON.parse(raw); } catch { return NextResponse.json({ error: "Debug artifact payload is not valid JSON." }, { status: 400 }); }
  const parsed = ArtifactSchema.safeParse(payload);
  if (!parsed.success) return NextResponse.json({ error: "Invalid debug artifact metadata.", issues: parsed.error.issues }, { status: 400 });
  if (!/^[A-Za-z0-9+/=\s]+$/.test(parsed.data.contentBase64)) return NextResponse.json({ error: "contentBase64 is not valid base64." }, { status: 400 });
  const content = Buffer.from(parsed.data.contentBase64, "base64");
  if (content.length > MAX_ARTIFACT_BYTES) return NextResponse.json({ error: "Debug artifact exceeds the size limit." }, { status: 413 });
  const tenant = authorization.tenant;
  const artifact = await new ArtifactQuarantine().ingest({
    content,
    filename: parsed.data.filename,
    source: "debug-artifact",
    mediaType: parsed.data.mediaType,
    labels: { tenant, platform: parsed.data.platform, release: parsed.data.release, build: parsed.data.build ?? "", kind: parsed.data.kind }
  });
  return NextResponse.json({ accepted: true, artifact }, { status: 202 });
}

export async function GET(request: Request) {
  const authorization = verifyWebhookAuthorization(request.headers);
  if (!authorization.ok) {
    const limited = await enforceRateLimit(request, "webhook", "anonymous");
    if (limited) return limited;
    return NextResponse.json({ error: authorization.error }, { status: authorization.status });
  }
  const limited = await enforceRateLimit(request, "webhook", intakeCredentialBucket(request));
  if (limited) return limited;
  const url = new URL(request.url);
  const tenant = authorization.tenant;
  const labels = Object.fromEntries(["platform", "release", "build", "kind"].flatMap((key) => url.searchParams.get(key) ? [[key, url.searchParams.get(key)!]] : []));
  const artifacts = await new ArtifactQuarantine().list({ labels: { tenant, ...labels } });
  return NextResponse.json({ artifacts: artifacts.map(({ id, kind, filename, bytes, digest, quarantinedAt, labels }) => ({ id, kind, filename, bytes, digest, quarantinedAt, labels })) });
}
