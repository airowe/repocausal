import { NextResponse } from "next/server";
import { enforceRateLimit, enforceTenantRateLimit } from "@/lib/http/rate-limit";
import { getIncidentStore } from "@/lib/intake/store-factory";
import { incidentFromSlack, parseSlackCommand, slackAcknowledgement, tenantForSlackTeam, verifySlackSignature } from "@/lib/integrations/slack";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const MAX_BODY = 100_000;

export async function POST(request: Request) {
  const limited = await enforceRateLimit(request, "webhook");
  if (limited) return limited;
  if (!request.headers.get("content-type")?.includes("application/x-www-form-urlencoded")) return NextResponse.json({ error: "Slack commands must be form encoded." }, { status: 415 });
  const raw = await request.text();
  if (Buffer.byteLength(raw) > MAX_BODY) return NextResponse.json({ error: "Slack command is too large." }, { status: 413 });
  const verified = verifySlackSignature(request.headers, raw);
  if (!verified.ok) return NextResponse.json({ error: verified.error }, { status: verified.status });
  const command = parseSlackCommand(raw);
  if (command.command !== "/rca") return NextResponse.json({ error: "Unsupported Slack command." }, { status: 400 });
  try {
    const tenant = tenantForSlackTeam(command.teamId);
    const tenantLimited = await enforceTenantRateLimit(tenant, "slack");
    if (tenantLimited) return tenantLimited;
    const signal = incidentFromSlack(command);
    const stored = await (await getIncidentStore(tenant)).ingest(signal, { slack: command }, tenant);
    return NextResponse.json(slackAcknowledgement({ incidentId: stored.id, title: stored.title, tenant, url: new URL(`/?intake=${stored.id}`, request.url).toString() }));
  } catch (error) {
    return NextResponse.json({ response_type: "ephemeral", text: error instanceof Error ? error.message : "RCA request failed." }, { status: 400 });
  }
}
