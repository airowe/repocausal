import { IncidentInbox, type IncidentStore } from "@/lib/intake/store";
import { getIncidentStore } from "@/lib/intake/store-factory";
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

export interface CollectAuditOptions {
  tenant?: string;
  store?: IncidentStore;
  inboxRoot?: string;
}

export async function collectAuditEntries(input?: string | CollectAuditOptions): Promise<AuditEntry[]> {
  const options: CollectAuditOptions = typeof input === "string" ? { inboxRoot: input } : input ?? {};
  const tenant = options.tenant;
  const store = options.store ?? (options.inboxRoot ? new IncidentInbox(options.inboxRoot) : await getIncidentStore(tenant));
  const incidents = (await store.listAuditIncidents({ tenant, limit: 10_000 }))
    .filter((incident) => !tenant || incident.tenant === tenant);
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
  for (const record of await store.listRetentionDeletions(tenant)) {
    entries.push({
      type: "retention-deletion",
      at: record.deletedAt,
      actor: "retention-policy",
      tenant: record.tenant,
      incidentId: record.incidentId,
      title: null,
      source: record.source,
      status: null,
      detail: `Deleted after last seen ${record.lastSeenAt ?? "unknown"} (${record.reason})`
    });
  }
  const ledger = (await new EvidenceLedger().read().catch(() => []))
    .filter((entry) => !tenant || entry.tenant === tenant);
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
