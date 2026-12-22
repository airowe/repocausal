import { NextResponse } from "next/server";
import { enforceRateLimit, enforceTenantRateLimit } from "@/lib/http/rate-limit";
import { getIncidentStore } from "@/lib/intake/store-factory";
import { incidentFromSlack, parseSlackCommand, parseSlackIntent, slackAcknowledgement, slackCanApprove, tenantForSlackTeam, verifySlackSignature } from "@/lib/integrations/slack";
import { getJobQueue } from "@/lib/jobs/queue-factory";
import { IncidentCommander } from "@/lib/commander/incident-commander";
import { getQueueControl, setQueueControl } from "@/lib/jobs/control";
import { cancelJob } from "@/lib/jobs/cancel";
import { retryJob } from "@/lib/jobs/retry";
import { createReplayGuard } from "@/lib/intake/replay-guard";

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
  const replay = await (await createReplayGuard()).checkAndRemember(`slack:${request.headers.get("x-slack-request-timestamp")}:${request.headers.get("x-slack-signature")}`);
  if (replay.duplicate) return NextResponse.json({ response_type: "ephemeral", text: "Duplicate Slack command delivery ignored." });
  const command = parseSlackCommand(raw);
  if (command.command !== "/rca") return NextResponse.json({ error: "Unsupported Slack command." }, { status: 400 });
  try {
    const tenant = tenantForSlackTeam(command.teamId);
    const tenantLimited = await enforceTenantRateLimit(tenant, "slack");
    if (tenantLimited) return tenantLimited;
    const intent = parseSlackIntent(command.text);
    if (intent.kind === "help") return NextResponse.json({ response_type: "ephemeral", text: "*Causehound commands*\n`/rca <bug report> [repo:owner/name] [service:name] [severity:critical]`\n`/rca approve <incidentId>`\n`/rca status <incidentId>`\n`/rca cancel <incidentId>`\n`/rca retry <incidentId>`\n`/rca assign <incidentId> <owner>`\n`/rca ack <incidentId> [assignee]` · `/rca escalate <incidentId> [target] [reason]`\n`/rca open <incidentId>` · `/rca note <incidentId> <text>`\n`/rca severity <incidentId> <level>`\n`/rca tag <incidentId> <key>=<value>` · `/rca untag <incidentId> <key>`\n`/rca pause` · `/rca resume` · `/rca queue`" });
    if (intent.kind === "approve") {
      if (!slackCanApprove(command.userId)) return NextResponse.json({ response_type: "ephemeral", text: "You are not authorized to approve Huse jobs from Slack." }, { status: 403 });
      const approved = await new IncidentCommander(await getJobQueue(), {}).approve(intent.incidentId, `slack:${command.userName}`, tenant);
      return NextResponse.json({ response_type: "ephemeral", text: approved ? `Approved ${intent.incidentId}. Publishing job ${approved.id}.` : `No awaiting-approval job found for ${intent.incidentId}.` });
    }
    if (intent.kind === "tag" || intent.kind === "untag") {
      if (!slackCanApprove(command.userId)) return NextResponse.json({ response_type: "ephemeral", text: "You are not authorized to change incident tags from Slack." }, { status: 403 });
      const store = await getIncidentStore(tenant);
      if (typeof store.updateTags !== "function") return NextResponse.json({ response_type: "ephemeral", text: "Incident tags are unavailable." }, { status: 501 });
      const tags = intent.kind === "tag" ? { [intent.key]: intent.value } : {};
      const remove = intent.kind === "untag" ? [intent.key] : [];
      const updated = await store.updateTags(intent.incidentId, tags, remove, `slack:${command.userName}`, tenant);
      return NextResponse.json({ response_type: "ephemeral", text: updated ? `Updated tags on ${intent.incidentId}: ${Object.keys(updated.tags).join(", ") || "none"}.` : `Incident ${intent.incidentId} was not found.` });
    }
    if (intent.kind === "open") {
      return NextResponse.json({ response_type: "ephemeral", text: `Open ${intent.incidentId}: ${new URL(`/inbox?incident=${encodeURIComponent(intent.incidentId)}`, request.url).toString()}` });
    }
    if (intent.kind === "severity") {
      if (!slackCanApprove(command.userId)) return NextResponse.json({ response_type: "ephemeral", text: "You are not authorized to change incident severity from Slack." }, { status: 403 });
      const store = await getIncidentStore(tenant);
      if (typeof store.updateSeverity !== "function") return NextResponse.json({ response_type: "ephemeral", text: "Severity updates are unavailable." }, { status: 501 });
      const updated = await store.updateSeverity(intent.incidentId, intent.severity, `slack:${command.userName}`, tenant);
      return NextResponse.json({ response_type: "ephemeral", text: updated ? `${intent.incidentId} severity set to ${updated.severity}.` : `Incident ${intent.incidentId} was not found.` });
    }
    if (intent.kind === "note") {
      if (!slackCanApprove(command.userId)) return NextResponse.json({ response_type: "ephemeral", text: "You are not authorized to add incident notes from Slack." }, { status: 403 });
      const store = await getIncidentStore(tenant);
      if (typeof store.addNote !== "function") return NextResponse.json({ response_type: "ephemeral", text: "Incident notes are unavailable." }, { status: 501 });
      const noted = await store.addNote(intent.incidentId, intent.note, `slack:${command.userName}`, tenant);
      return NextResponse.json({ response_type: "ephemeral", text: noted ? `Added note to ${intent.incidentId}. ${noted.notes.length} note(s) recorded.` : `Incident ${intent.incidentId} was not found.` });
    }
    if (intent.kind === "assign") {
      if (!slackCanApprove(command.userId)) return NextResponse.json({ response_type: "ephemeral", text: "You are not authorized to assign incidents from Slack." }, { status: 403 });
      const store = await getIncidentStore(tenant);
      if (typeof store.assign !== "function") return NextResponse.json({ response_type: "ephemeral", text: "Incident assignment is unavailable." }, { status: 501 });
      const assigned = await store.assign(intent.incidentId, intent.assignee, `slack:${command.userName}`, tenant);
      return NextResponse.json({ response_type: "ephemeral", text: assigned ? `${intent.incidentId} assigned to ${assigned.assignee}.` : `Incident ${intent.incidentId} was not found.` });
    }
    if (intent.kind === "ack") {
      if (!slackCanApprove(command.userId)) return NextResponse.json({ response_type: "ephemeral", text: "You are not authorized to acknowledge incidents from Slack." }, { status: 403 });
      const store = await getIncidentStore(tenant);
      if (typeof store.acknowledge !== "function") return NextResponse.json({ response_type: "ephemeral", text: "Incident acknowledgement is unavailable." }, { status: 501 });
      const actor = `slack:${command.userName}`;
      const updated = await store.acknowledge(intent.incidentId, actor, tenant, intent.assignee ?? actor);
      return NextResponse.json({ response_type: "ephemeral", text: updated ? `${intent.incidentId} acknowledged by ${actor}; assigned to ${updated.assignee}.` : `Incident ${intent.incidentId} was not found.` });
    }
    if (intent.kind === "escalate") {
      if (!slackCanApprove(command.userId)) return NextResponse.json({ response_type: "ephemeral", text: "You are not authorized to escalate incidents from Slack." }, { status: 403 });
      const store = await getIncidentStore(tenant);
      if (typeof store.escalate !== "function") return NextResponse.json({ response_type: "ephemeral", text: "Incident escalation is unavailable." }, { status: 501 });
      const actor = `slack:${command.userName}`;
      const updated = await store.escalate(intent.incidentId, intent.target ?? "on-call", intent.reason ?? null, actor, tenant);
      return NextResponse.json({ response_type: "ephemeral", text: updated ? `${intent.incidentId} escalated to ${updated.assignee}.` : `Incident ${intent.incidentId} was not found.` });
    }
    if (intent.kind === "retry") {
      if (!slackCanApprove(command.userId)) return NextResponse.json({ response_type: "ephemeral", text: "You are not authorized to retry Huse jobs from Slack." }, { status: 403 });
      const queue = await getJobQueue();
      const candidates = (await queue.list()).filter((job) => job.tenant === tenant && ["failed", "dead"].includes(job.status) && job.payload && typeof job.payload === "object" && (job.payload as { incidentId?: string }).incidentId === intent.incidentId);
      let retried = 0;
      for (const job of candidates) if (await retryJob(queue, job.id, `slack:${command.userName}`, tenant)) retried += 1;
      return NextResponse.json({ response_type: "ephemeral", text: retried ? `Queued ${retried} Huse retry job(s) for ${intent.incidentId}.` : `No retryable Huse jobs found for ${intent.incidentId}.` });
    }
    if (intent.kind === "cancel") {
      if (!slackCanApprove(command.userId)) return NextResponse.json({ response_type: "ephemeral", text: "You are not authorized to cancel Huse jobs from Slack." }, { status: 403 });
      const queue = await getJobQueue();
      const candidates = (await queue.list()).filter((job) => job.tenant === tenant && ["queued", "running"].includes(job.status) && job.payload && typeof job.payload === "object" && (job.payload as { incidentId?: string }).incidentId === intent.incidentId);
      let cancelled = 0;
      for (const job of candidates) if (await cancelJob(queue, job.id, `slack:${command.userName}`, tenant)) cancelled += 1;
      return NextResponse.json({ response_type: "ephemeral", text: cancelled ? `Cancelled ${cancelled} Huse job(s) for ${intent.incidentId}.` : `No cancellable Huse jobs found for ${intent.incidentId}.` });
    }
    if (intent.kind === "queue") {
      if (!slackCanApprove(command.userId)) return NextResponse.json({ response_type: "ephemeral", text: "You are not authorized to inspect the Huse queue from Slack." }, { status: 403 });
      const control = await getQueueControl(tenant);
      const counts = (await (await getJobQueue()).list()).filter((job) => job.tenant === tenant).reduce((result, job) => { result[job.status] = (result[job.status] ?? 0) + 1; return result; }, {} as Record<string, number>);
      return NextResponse.json({ response_type: "ephemeral", text: `Huse queue for ${tenant}: *${control.paused ? "paused" : "running"}*\n${Object.entries(counts).map(([status, count]) => `${status}: ${count}`).join(" · ") || "no jobs"}` });
    }
    if (intent.kind === "pause" || intent.kind === "resume") {
      if (!slackCanApprove(command.userId)) return NextResponse.json({ response_type: "ephemeral", text: "You are not authorized to control the Huse queue from Slack." }, { status: 403 });
      const control = await setQueueControl({ paused: intent.kind === "pause", reason: `slack:${command.userName}` }, `slack:${command.userName}`, tenant);
      return NextResponse.json({ response_type: "ephemeral", text: `Huse queue is ${control.paused ? "paused" : "running"} for ${tenant}.` });
    }
    if (intent.kind === "status") {
      const jobs = (await (await getJobQueue()).list()).filter((job) => {
        const payload = job.payload && typeof job.payload === "object" ? job.payload as { incidentId?: string; tenant?: string; stage?: string } : {};
        return payload.incidentId === intent.incidentId && job.tenant === tenant;
      });
      return NextResponse.json({ response_type: "ephemeral", text: jobs.length ? jobs.map((job) => { const payload = job.payload as { stage?: string }; return `${payload.stage ?? job.type}: ${job.status} (attempts ${job.attempts}, priority ${job.priority})`; }).join("\n") : `No Huse jobs found for ${intent.incidentId}.` });
    }
    const signal = incidentFromSlack({ ...command, text: intent.text });
    const stored = await (await getIncidentStore(tenant)).ingest(signal, { slack: command }, tenant);
    return NextResponse.json(slackAcknowledgement({ incidentId: stored.id, title: stored.title, tenant, url: new URL(`/?intake=${stored.id}`, request.url).toString() }));
  } catch {
    return NextResponse.json({ response_type: "ephemeral", text: "RCA request failed. Check the queue and incident logs.", code: "SLACK_COMMAND_FAILED" }, { status: 400 });
  }
}
