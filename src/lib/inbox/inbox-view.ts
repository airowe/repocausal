import type { StoredIncident } from "@/lib/intake/types";

export function priorityClass(band: string): string {
  return band === "P0" ? "text-red" : band === "P1" ? "text-amber" : band === "P2" ? "text-cyan" : "text-faint";
}

export function incidentTimeline(incident: StoredIncident): Array<{ id: string; at: string; kind: string; actor: string; text: string }> {
  return [
    ...incident.statusHistory.map((item, index) => ({ id: `status-${index}-${item.at}`, at: item.at, kind: "status", actor: item.by, text: `changed to ${item.status}` })),
    ...incident.notes.map((note) => ({ id: `note-${note.id}`, at: note.at, kind: "note", actor: note.by, text: note.body })),
    ...incident.events.map((event) => ({ id: `event-${event.id}`, at: event.at, kind: "signal", actor: "webhook", text: `received ${event.externalId}` })),
    ...(incident.mergedInto ? [{ id: `merged-${incident.mergedInto}`, at: incident.lastSeenAt, kind: "merge", actor: "inbox", text: `merged into ${incident.mergedInto}` }] : [])
  ].sort((left, right) => right.at.localeCompare(left.at));
}

export function severityVariant(severity: StoredIncident["severity"]): "red" | "amber" | "cyan" | "outline" {
  if (severity === "critical" || severity === "high") return "red";
  if (severity === "medium") return "amber";
  if (severity === "low") return "cyan";
  return "outline";
}
