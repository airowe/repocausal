import type { StoredIncident } from "@/lib/intake/types";
import { scoreIncidentPriority } from "@/lib/intake/priority";

export type InboxSort = "newest" | "oldest" | "severity" | "occurrences" | "priority";
export interface InboxPage<T> { items: T[]; page: number; pageCount: number; pageSize: number; total: number; start: number; end: number }

const severityRank = { critical: 4, high: 3, medium: 2, low: 1, info: 0 } as const;

export function sortIncidents(items: StoredIncident[], sort: InboxSort): StoredIncident[] {
  return [...items].sort((left, right) => {
    if (sort === "oldest") return left.lastSeenAt.localeCompare(right.lastSeenAt) || left.id.localeCompare(right.id);
    if (sort === "severity") return severityRank[right.severity] - severityRank[left.severity] || right.lastSeenAt.localeCompare(left.lastSeenAt);
    if (sort === "occurrences") return right.occurrences - left.occurrences || right.lastSeenAt.localeCompare(left.lastSeenAt);
    if (sort === "priority") return scoreIncidentPriority(right).score - scoreIncidentPriority(left).score || right.lastSeenAt.localeCompare(left.lastSeenAt);
    return right.lastSeenAt.localeCompare(left.lastSeenAt) || left.id.localeCompare(right.id);
  });
}

export function paginateInbox<T>(items: T[], requestedPage: number, pageSize: number): InboxPage<T> {
  const safeSize = Math.max(1, Math.floor(pageSize));
  const pageCount = Math.max(1, Math.ceil(items.length / safeSize));
  const page = Math.max(1, Math.min(pageCount, Math.floor(requestedPage) || 1));
  const offset = (page - 1) * safeSize;
  const pageItems = items.slice(offset, offset + safeSize);
  return { items: pageItems, page, pageCount, pageSize: safeSize, total: items.length, start: items.length ? offset + 1 : 0, end: offset + pageItems.length };
}

export function appendInboxPage(existing: StoredIncident[], page: StoredIncident[]): StoredIncident[] {
  const known = new Set(existing.map((item) => item.id));
  return [...existing, ...page.filter((item) => !known.has(item.id))];
}
