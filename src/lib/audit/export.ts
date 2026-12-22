import { promises as fs } from "node:fs";
import path from "node:path";
import { storageSettings } from "@/lib/runtime/settings";
import { IncidentInbox } from "@/lib/intake/store";
import { EvidenceLedger } from "./evidence-ledger";

export interface AuditEntry {
  type: "incident-status" | "retention-deletion" | "evidence-ledger";
  at: string;
  actor: string | null;
  tenant: string | null;
  incidentId: string;
  title: string | null;
  source: string | null;
  status: string | null;
  detail: string;
}

export async function collectAuditEntries(inboxRoot = storageSettings().inboxDir): Promise<AuditEntry[]> {
  const inbox = new IncidentInbox(inboxRoot);
  const incidents = await inbox.list(10_000, { includeMerged: true });
  const entries: AuditEntry[] = [];
  for (const incident of incidents) {
    for (const event of incident.statusHistory) {
      entries.push({
        type: "incident-status",
        at: event.at,
        actor: event.by,
        tenant: incident.tenant,
        incidentId: incident.id,
        title: incident.title,
        source: incident.source,
        status: event.status,
        detail: `${incident.title} moved to ${event.status}`
      });
    }
  }
  const deletions = await fs.readFile(path.join(inboxRoot, "audit", "deletions.jsonl"), "utf8").catch(() => "");
  for (const line of deletions.split("\n").filter(Boolean)) {
    try {
      const record = JSON.parse(line) as { id?: string; tenant?: string; source?: string; lastSeenAt?: string; deletedAt?: string; reason?: string };
      if (!record.id || !record.deletedAt) continue;
      entries.push({
        type: "retention-deletion",
        at: record.deletedAt,
        actor: "retention-policy",
        tenant: record.tenant ?? null,
        incidentId: record.id,
        title: null,
        source: record.source ?? null,
        status: null,
        detail: `Deleted after last seen ${record.lastSeenAt ?? "unknown"} (${record.reason ?? "retention"})`
      });
    } catch { /* preserve no malformed audit line as trusted data */ }
  }
  const ledger = await new EvidenceLedger().read().catch(() => []);
  for (const entry of ledger) {
    entries.push({
      type: "evidence-ledger",
      at: entry.at,
      actor: entry.actor,
      tenant: entry.tenant,
      incidentId: entry.subject,
      title: entry.kind,
      source: "evidence-ledger",
      status: null,
      detail: `${entry.kind} · sequence ${entry.sequence} · payload ${entry.payloadHash.slice(0, 12)}`
    });
  }
  return entries.sort((left, right) => right.at.localeCompare(left.at));
}

export function auditToMarkdown(entries: AuditEntry[]): string {
  return [
    "# Causehound audit export",
    "",
    `Generated: ${new Date().toISOString()}`,
    `Entries: ${entries.length}`,
    "",
    "| Time | Type | Incident | Actor | Detail |",
    "| --- | --- | --- | --- | --- |",
    ...entries.map((entry) => `| ${entry.at} | ${entry.type} | ${entry.incidentId} | ${entry.actor ?? ""} | ${entry.detail.replaceAll("|", "\\|")} |`),
    ""
  ].join("\n");
}
