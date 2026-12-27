"use client";

import { useMemo, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, Check, Clipboard, ExternalLink, Inbox, Loader2, LogOut, Search, ShieldCheck, Smartphone, TerminalSquare } from "lucide-react";
import type { StoredIncident } from "@/lib/intake/types";
import { symbolicateCrash, type CrashPlatform } from "@/lib/mobile/symbolicate";
import { appendInboxPage, paginateInbox, sortIncidents, type InboxSort } from "@/lib/inbox/pagination";
import { parseSavedViews, removeSavedView, serializeSavedViews, upsertSavedView, viewSort, type SavedView } from "@/lib/inbox/saved-views";
import { scoreIncidentPriority } from "@/lib/intake/priority";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { incidentTimeline, priorityClass, severityVariant } from "@/lib/inbox/inbox-view";

export function InboxClient({ incidents, total: initialTotal, initialId, role, actor, huseWorker }: { incidents: StoredIncident[]; total: number; initialId?: string; role: "viewer" | "responder" | "admin"; actor: string; huseWorker: boolean }) {
  const router = useRouter();
  const [items, setItems] = useState(incidents);
  const [total, setTotal] = useState(initialTotal);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [huseMessage, setHuseMessage] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [source, setSource] = useState("all");
  const [assigneeFilter, setAssigneeFilter] = useState("all");
  const [tagFilter, setTagFilter] = useState("all");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [viewName, setViewName] = useState("");
  const [selectedViewId, setSelectedViewId] = useState("");
  const [sort, setSort] = useState<InboxSort>("newest");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [selectedId, setSelectedId] = useState(initialId ?? incidents[0]?.id ?? "");
  const [copied, setCopied] = useState(false);
  const [statusUpdating, setStatusUpdating] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [notifyState, setNotifyState] = useState<string | null>(null);
  const [notifyDecision, setNotifyDecision] = useState<{ decision: string; sinkIds: string[]; reasons: string[] } | null>(null);
  const [selectedEventIds, setSelectedEventIds] = useState<string[]>([]);
  const [mergeTargetId, setMergeTargetId] = useState("");
  const [grouping, setGrouping] = useState(false);
  const [assigneeDraft, setAssigneeDraft] = useState<string | null>(null);
  const [noteDraft, setNoteDraft] = useState("");
  const [collaboration, setCollaboration] = useState(false);
  const [tagKey, setTagKey] = useState("");
  const [tagValue, setTagValue] = useState("");
  const [escalationTarget, setEscalationTarget] = useState("");
  const [escalationReason, setEscalationReason] = useState("");
  const canRespond = role === "responder" || role === "admin";
  const savedViews = parseSavedViews(useSyncExternalStore(subscribeSavedViews, savedViewsSnapshot, serverSavedViewsSnapshot));
  const sources = useMemo(() => [...new Set(items.map((incident) => incident.source))].sort(), [items]);
  const assignees = useMemo(() => [...new Set(items.map((incident) => incident.assignee).filter((value): value is string => Boolean(value)))].sort(), [items]);
  const tagKeys = useMemo(() => [...new Set(items.flatMap((incident) => Object.keys(incident.tags)))].sort(), [items]);
  const filtered = items.filter((incident) => {
    const matchesSource = source === "all" || incident.source === source;
    const matchesAssignee = assigneeFilter === "all" || (assigneeFilter === "unassigned" ? !incident.assignee : incident.assignee === assigneeFilter);
    const matchesTag = tagFilter === "all" || Object.hasOwn(incident.tags, tagFilter);
    const tagText = Object.entries(incident.tags).map(([key, value]) => `${key} ${value}`).join(" ");
    const haystack = `${incident.title} ${incident.description} ${incident.service ?? ""} ${incident.repositoryHint ?? ""} ${incident.stackTrace ?? ""} ${incident.assignee ?? ""} ${incident.notes.map((note) => note.body).join(" ")} ${tagText}`.toLowerCase();
    return matchesSource && matchesAssignee && matchesTag && haystack.includes(query.toLowerCase());
  });
  const sorted = sortIncidents(filtered, sort);
  const visible = paginateInbox(sorted, page, pageSize);
  const selected = items.find((incident) => incident.id === selectedId) ?? visible.items[0] ?? items[0] ?? null;
  const timeline = selected ? incidentTimeline(selected) : [];
  const selectedStack = selected?.stackTrace ?? "";
  const selectedPlatform = (selected?.platform ?? "unknown") as CrashPlatform;
  const symbolication = selectedStack ? symbolicateCrash({ stack: selectedStack, repositoryFiles: [], platform: selectedPlatform }) : null;

  async function loadMore() {
    if (loadingMore || items.length >= total) return;
    setLoadingMore(true);
    setLoadError(null);
    try {
      const response = await fetch(`/api/inbox?offset=${items.length}&limit=200`);
      const payload = await response.json() as { incidents?: StoredIncident[]; total?: number; error?: string };
      if (!response.ok || !payload.incidents) throw new Error(payload.error ?? `Load failed with ${response.status}`);
      setItems((current) => appendInboxPage(current, payload.incidents!));
      if (typeof payload.total === "number") setTotal(payload.total);
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : String(error));
    } finally {
      setLoadingMore(false);
    }
  }

  async function startHuse() {
    if (!selected || role !== "admin") return;
    setActionError(null);
    setHuseMessage(null);
    try {
      const response = await fetch("/api/admin/huse/start", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ incidentId: selected.id })
      });
      const payload = await response.json() as { job?: { id: string }; error?: string };
      if (!response.ok || !payload.job) throw new Error(payload.error ?? `Start failed with ${response.status}`);
      setHuseMessage(huseWorker
        ? `Huse job ${payload.job.id.slice(0, 12)} queued. The application worker will claim it.`
        : `Huse job ${payload.job.id.slice(0, 12)} queued. Run huse worker --analysis <file> so a worker can claim it.`);
    } catch (error) {
      setActionError(error instanceof Error ? error.message : String(error));
    }
  }

  async function bulkUpdate(status: StoredIncident["status"]) {
    if (!canRespond || selectedIds.length === 0) return;
    setStatusUpdating(`bulk:${status}`);
    setActionError(null);
    try {
      const results = await Promise.all(selectedIds.map(async (id) => {
        const response = await fetch(`/api/inbox/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ status }) });
        const payload = await response.json() as { incident?: StoredIncident; error?: string };
        if (!response.ok || !payload.incident) throw new Error(payload.error ?? `Update failed with ${response.status}`);
        return payload.incident;
      }));
      setItems((current) => current.map((incident) => results.find((updated) => updated.id === incident.id) ?? incident));
      setSelectedIds([]);
    } catch (error) { setActionError(error instanceof Error ? error.message : String(error)); }
    finally { setStatusUpdating(null); }
  }

  function persistViews(views: SavedView[]) {
    window.localStorage.setItem(SAVED_VIEWS_KEY, serializeSavedViews(views));
    window.dispatchEvent(new Event(SAVED_VIEWS_EVENT));
  }

  function saveCurrentView() {
    const name = viewName.trim();
    if (!name) return;
    const view: SavedView = { id: globalThis.crypto.randomUUID(), name, query, source, assignee: assigneeFilter, tag: tagFilter, sort, pageSize, createdAt: new Date().toISOString() };
    persistViews(upsertSavedView(savedViews, view));
    setViewName("");
  }

  function applySavedView(id: string) {
    const view = savedViews.find((item) => item.id === id);
    setSelectedViewId(id);
    if (!view) return;
    setQuery(view.query);
    setSource(view.source);
    setAssigneeFilter(view.assignee);
    setTagFilter(view.tag);
    setSort(viewSort(view.sort));
    setPageSize(view.pageSize);
    setPage(1);
  }

  function deleteSavedView() {
    if (!selectedViewId) return;
    persistViews(removeSavedView(savedViews, selectedViewId));
    setSelectedViewId("");
  }

  function toggleSelected(id: string) {
    setSelectedIds((current) => current.includes(id) ? current.filter((item) => item !== id) : [...current, id]);
  }

  async function updateStatus(status: StoredIncident["status"]) {
    if (!selected || !canRespond) return;
    setStatusUpdating(status);
    setActionError(null);
    try {
      const response = await fetch(`/api/inbox/${selected.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status })
      });
      const payload = await response.json() as { incident?: StoredIncident; error?: string };
      if (!response.ok || !payload.incident) throw new Error(payload.error ?? `Update failed with ${response.status}`);
      setItems((current) => current.map((incident) => incident.id === payload.incident!.id ? payload.incident! : incident));
    } catch (error) {
      setActionError(error instanceof Error ? error.message : String(error));
    } finally {
      setStatusUpdating(null);
    }
  }

  async function acknowledgeSelected() {
    if (!selected || !canRespond || selected.acknowledgedAt) return;
    setStatusUpdating("acknowledge");
    setActionError(null);
    try {
      const assignee = (assigneeDraft ?? selected.assignee ?? "").trim();
      const response = await fetch(`/api/inbox/${selected.id}/acknowledge`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(assignee ? { assignee } : {})
      });
      const payload = await response.json() as { incident?: StoredIncident; error?: string };
      if (!response.ok || !payload.incident) throw new Error(payload.error ?? `Acknowledge failed with ${response.status}`);
      setItems((current) => current.map((incident) => incident.id === payload.incident!.id ? payload.incident! : incident));
      setAssigneeDraft(null);
    } catch (error) {
      setActionError(error instanceof Error ? error.message : String(error));
    } finally {
      setStatusUpdating(null);
    }
  }

  async function escalateSelected() {
    if (!selected || !canRespond || !escalationTarget.trim()) return;
    setStatusUpdating("escalate");
    setActionError(null);
    try {
      const reason = escalationReason.trim();
      const response = await fetch(`/api/inbox/${selected.id}/escalate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ target: escalationTarget.trim(), ...(reason ? { reason } : {}) })
      });
      const payload = await response.json() as { incident?: StoredIncident; error?: string };
      if (!response.ok || !payload.incident) throw new Error(payload.error ?? `Escalation failed with ${response.status}`);
      setItems((current) => current.map((incident) => incident.id === payload.incident!.id ? payload.incident! : incident));
      setEscalationTarget("");
      setEscalationReason("");
      setAssigneeDraft(null);
    } catch (error) {
      setActionError(error instanceof Error ? error.message : String(error));
    } finally {
      setStatusUpdating(null);
    }
  }

  async function previewNotifications() {
    if (!selected) return;
    setNotifyState("previewing…");
    setActionError(null);
    try {
      const response = await fetch(`/api/inbox/${selected.id}/notify`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ dryRun: true }) });
      const payload = await response.json() as { decision?: { decision: string; sinkIds: string[]; reasons: string[] }; error?: string };
      if (!response.ok && !payload.decision) throw new Error(payload.error ?? `Preview failed with ${response.status}`);
      setNotifyDecision(payload.decision ?? null);
      setNotifyState(null);
    } catch (error) {
      setNotifyState(null);
      setActionError(error instanceof Error ? error.message : String(error));
    }
  }

  async function updateSeverity(severity: StoredIncident["severity"]) {
    if (!selected || !canRespond) return;
    setStatusUpdating(`severity:${severity}`);
    setActionError(null);
    try {
      const response = await fetch(`/api/inbox/${selected.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ severity }) });
      const payload = await response.json() as { incident?: StoredIncident; error?: string };
      if (!response.ok || !payload.incident) throw new Error(payload.error ?? `Update failed with ${response.status}`);
      setItems((current) => current.map((incident) => incident.id === payload.incident!.id ? payload.incident! : incident));
    } catch (error) { setActionError(error instanceof Error ? error.message : String(error)); }
    finally { setStatusUpdating(null); }
  }

  async function notifySinks() {
    if (!selected) return;
    setNotifyState("sending…");
    setActionError(null);
    try {
      const response = await fetch(`/api/inbox/${selected.id}/notify`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ approved: true }) });
      const payload = await response.json() as { delivered?: number; results?: Array<{ sink: string; ok: boolean }>; error?: string };
      if (!response.ok) throw new Error(payload.error ?? `Notify failed with ${response.status}`);
      setNotifyState(`${payload.delivered ?? 0}/${payload.results?.length ?? 0} sinks delivered`);
      setNotifyDecision(null);
    } catch (error) {
      setNotifyState(null);
      setActionError(error instanceof Error ? error.message : String(error));
    }
  }

  async function splitSelected() {
    if (!selected || !canRespond || selectedEventIds.length === 0) return;
    setGrouping(true);
    setActionError(null);
    try {
      const response = await fetch(`/api/inbox/${selected.id}/split`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ eventIds: selectedEventIds })
      });
      const payload = await response.json() as { incident?: StoredIncident; source?: StoredIncident; error?: string };
      if (!response.ok || !payload.incident || !payload.source) throw new Error(payload.error ?? `Split failed with ${response.status}`);
      setItems((current) => [payload.incident!, ...current.map((incident) => incident.id === payload.source!.id ? payload.source! : incident)]);
      setTotal((value) => value + 1);
      setSelectedId(payload.incident.id);
      setSelectedEventIds([]);
    } catch (error) {
      setActionError(error instanceof Error ? error.message : String(error));
    } finally {
      setGrouping(false);
    }
  }

  async function mergeInto() {
    if (!selected || !canRespond || !mergeTargetId) return;
    setGrouping(true);
    setActionError(null);
    try {
      const response = await fetch("/api/inbox/merge", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sourceId: selected.id, targetId: mergeTargetId })
      });
      const payload = await response.json() as { incident?: StoredIncident; source?: StoredIncident; error?: string };
      if (!response.ok || !payload.incident) throw new Error(payload.error ?? `Merge failed with ${response.status}`);
      setItems((current) => current.filter((incident) => incident.id !== selected.id).map((incident) => incident.id === payload.incident!.id ? payload.incident! : incident));
      setTotal((value) => Math.max(0, value - 1));
      setSelectedId(payload.incident.id);
      setMergeTargetId("");
    } catch (error) {
      setActionError(error instanceof Error ? error.message : String(error));
    } finally {
      setGrouping(false);
    }
  }

  async function collaborate(input: { assignee?: string | null; note?: string; tags?: Record<string, string>; removeTags?: string[] }) {
    if (!selected || !canRespond) return;
    setCollaboration(true);
    setActionError(null);
    try {
      const response = await fetch(`/api/inbox/${selected.id}/collaboration`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input) });
      const payload = await response.json() as { incident?: StoredIncident; error?: string };
      if (!response.ok || !payload.incident) throw new Error(payload.error ?? `Collaboration failed with ${response.status}`);
      setItems((current) => current.map((incident) => incident.id === payload.incident!.id ? payload.incident! : incident));
      if (input.note) setNoteDraft("");
      if (input.assignee !== undefined) setAssigneeDraft(null);
      if (input.tags) { setTagKey(""); setTagValue(""); }
    } catch (error) {
      setActionError(error instanceof Error ? error.message : String(error));
    } finally {
      setCollaboration(false);
    }
  }

  async function logout() {
    const response = await fetch("/api/auth/logout", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ federated: true }) });
    const payload = await response.json().catch(() => ({})) as { redirectUrl?: string | null };
    if (payload.redirectUrl) {
      window.location.href = payload.redirectUrl;
      return;
    }
    router.replace("/login");
    router.refresh();
  }

  async function copyBrief() {
    if (!selected) return;
    const brief = [
      `# ${selected.title}`,
      `Source: ${selected.source}`,
      `Severity: ${selected.severity}`,
      `Service: ${selected.service ?? "unknown"}`,
      `Repository hint: ${selected.repositoryHint ?? "none"}`,
      `Platform: ${selected.platform}`,
      `Release: ${selected.release ?? "unknown"}`,
      `Occurrences: ${selected.occurrences}`,
      "",
      selected.description,
      selected.stackTrace ? `\n## Stack trace\n\n\`\`\`\n${selected.stackTrace}\n\`\`\`` : "",
      "",
      "## Links",
      ...selected.links.map((link) => `- ${link.label}: ${link.url}`)
    ].join("\n");
    await navigator.clipboard.writeText(brief);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1500);
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex h-12 shrink-0 items-center justify-between border-b border-line px-4">
        <div className="flex items-center gap-4">
          <Link href="/" className="flex items-center gap-1.5 text-[11px] text-faint hover:text-muted"><ArrowLeft className="size-3" /> Investigation</Link>
          <span className="flex items-center gap-1.5 text-[12px] font-medium text-ink"><Inbox className="size-3.5 text-amber" /> Incident inbox</span>
          <Badge variant="outline">{items.length < total ? `${items.length} of ${total} signals` : `${total} signals`}</Badge>
        </div>
        <div className="flex items-center gap-3">
          <span className="mono flex items-center gap-1 text-[9px] text-faint"><ShieldCheck className="size-3 text-green" /> {actor} · {role}</span>
          <button onClick={logout} className="flex items-center gap-1 text-[10px] text-faint hover:text-muted"><LogOut className="size-3" /> Sign out</button>
          <Link href="/benchmarks" className="text-[11px] text-faint hover:text-muted">Benchmarks</Link>
        </div>
      </div>

      {items.length === 0 ? (
        <EmptyInbox />
      ) : (
        <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-[320px_minmax(0,1fr)]">
          <aside className="flex min-h-0 flex-col border-r border-line bg-panel/60">
            <div className="space-y-2 border-b border-line p-3">
              <label className="flex h-8 items-center gap-2 rounded border border-line bg-[#090c10] px-2">
                <Search className="size-3.5 text-faint" />
                <input value={query} onChange={(event) => { setQuery(event.target.value); setPage(1); }} placeholder="Search title, stack, service" className="min-w-0 flex-1 bg-transparent text-[11px] text-ink placeholder:text-faint focus:outline-none" />
              </label>
              <div className="flex gap-1">
                <select aria-label="Sort incidents" value={sort} onChange={(event) => { setSort(event.target.value as InboxSort); setPage(1); }} className="h-7 flex-1 rounded border border-line bg-[#080b0f] px-1.5 text-[9px] text-muted"><option value="newest">Newest</option><option value="oldest">Oldest</option><option value="severity">Severity</option><option value="occurrences">Occurrences</option><option value="priority">Priority</option></select>
                <select aria-label="Incident page size" value={pageSize} onChange={(event) => { setPageSize(Number(event.target.value)); setPage(1); }} className="h-7 w-16 rounded border border-line bg-[#080b0f] px-1 text-[9px] text-muted"><option value={10}>10</option><option value={25}>25</option><option value={50}>50</option></select>
              </div>
              <div className="flex gap-1 overflow-x-auto">
                {["all", ...sources].map((item) => (
                  <button key={item} onClick={() => { setSource(item); setPage(1); }} className={cn("shrink-0 rounded border px-1.5 py-1 text-[9px] capitalize", source === item ? "border-amber/30 bg-amber/10 text-amber" : "border-line text-faint hover:text-muted")}>{item}</button>
                ))}
              </div>
              <div className="grid grid-cols-2 gap-1">
                <select aria-label="Filter by assignee" value={assigneeFilter} onChange={(event) => { setAssigneeFilter(event.target.value); setPage(1); }} className="h-7 w-full rounded border border-line bg-[#080b0f] px-1.5 text-[9px] text-muted">
                  <option value="all">All assignees</option>
                  <option value="unassigned">Unassigned</option>
                  {assignees.map((assignee) => <option key={assignee} value={assignee}>{assignee}</option>)}
                </select>
                <select aria-label="Filter by tag" value={tagFilter} onChange={(event) => { setTagFilter(event.target.value); setPage(1); }} className="h-7 w-full rounded border border-line bg-[#080b0f] px-1.5 text-[9px] text-muted">
                  <option value="all">All tags</option>
                  {tagKeys.map((key) => <option key={key} value={key}>{key}</option>)}
                </select>
              </div>
              <div className="grid grid-cols-[1fr_auto] gap-1">
                <input aria-label="Saved view name" value={viewName} onChange={(event) => setViewName(event.target.value)} placeholder="Name this view" className="h-7 min-w-0 rounded border border-line bg-[#080b0f] px-1.5 text-[9px] text-ink focus:border-line-strong focus:outline-none" />
                <Button variant="secondary" size="sm" disabled={!viewName.trim()} onClick={saveCurrentView}>Save</Button>
                <select aria-label="Saved views" value={selectedViewId} onChange={(event) => applySavedView(event.target.value)} className="h-7 min-w-0 rounded border border-line bg-[#080b0f] px-1.5 text-[9px] text-muted">
                  <option value="">Saved views</option>
                  {savedViews.map((view) => <option key={view.id} value={view.id}>{view.name}</option>)}
                </select>
                <Button variant="ghost" size="sm" disabled={!selectedViewId} onClick={deleteSavedView}>Delete</Button>
              </div>
            </div>
            {selectedIds.length > 0 && <div className="flex items-center gap-1 border-b border-line bg-amber/[0.04] px-2 py-1.5 text-[8px] text-amber"><span className="mr-auto">{selectedIds.length} selected</span><button disabled={!canRespond} onClick={() => bulkUpdate("triaged")} className="rounded border border-line px-1.5 py-0.5 text-muted hover:text-ink">Triage</button><button disabled={!canRespond} onClick={() => bulkUpdate("resolved")} className="rounded border border-line px-1.5 py-0.5 text-muted hover:text-ink">Resolve</button><button disabled={!canRespond} onClick={() => bulkUpdate("ignored")} className="rounded border border-line px-1.5 py-0.5 text-muted hover:text-ink">Dismiss</button><button aria-label="Clear selection" onClick={() => setSelectedIds([])} className="rounded px-1 text-faint hover:text-ink">×</button></div>}
            <div className="min-h-0 flex-1 overflow-auto">
              {visible.items.map((incident, incidentIndex) => (
                <div key={`${incident.id}-${incidentIndex}`} className={cn("flex w-full items-start gap-1 border-b border-line py-2.5 pl-2 pr-3 hover:bg-white/[0.025]", selected?.id === incident.id && "bg-amber/[0.045]")}>
                <input type="checkbox" aria-label={`Select incident ${incident.id}`} checked={selectedIds.includes(incident.id)} onChange={() => toggleSelected(incident.id)} className="mt-1 accent-amber" />
                <button onClick={() => setSelectedId(incident.id)} className="min-w-0 flex-1 text-left">
                  <div className="flex items-center gap-1.5">
                    <Badge variant={severityVariant(incident.severity)}>{incident.severity}</Badge>
                    <span className="mono text-[8px] uppercase text-faint">{incident.source}</span>
                    {incident.triage.likelyMobile && <Smartphone className="size-2.5 text-cyan" />}
                    <span className={`ml-auto mono text-[8px] ${priorityClass(scoreIncidentPriority(incident).band)}`}>{scoreIncidentPriority(incident).band}</span>
                    <span className="mono text-[8px] text-faint">{incident.occurrences}×</span>
                  </div>
                  <div className="mt-1.5 line-clamp-2 text-[10px] font-medium leading-4 text-ink">{incident.title}</div>
                  <div className="mono mt-1 truncate text-[8px] text-faint">{incident.service ?? incident.repositoryHint ?? "unmapped service"}</div>
                </button>
                </div>
              ))}
            </div>
            <div className="border-t border-line px-2 py-1.5 text-[8px] text-faint">
              <div className="flex items-center justify-between">
                <span className="mono">{visible.start}-{visible.end} of {visible.total}{items.length < total ? ` loaded · ${total} total` : ""}</span>
                <div className="flex items-center gap-1">
                  <button disabled={visible.page <= 1} onClick={() => setPage((value) => Math.max(1, value - 1))} className="rounded border border-line px-1.5 py-0.5 disabled:opacity-35">Prev</button>
                  <span className="mono">{visible.page}/{visible.pageCount}</span>
                  <button disabled={visible.page >= visible.pageCount} onClick={() => setPage((value) => Math.min(visible.pageCount, value + 1))} className="rounded border border-line px-1.5 py-0.5 disabled:opacity-35">Next</button>
                </div>
              </div>
              {items.length < total && (
                <div className="mt-1.5 space-y-1">
                  <Button variant="secondary" size="sm" className="w-full" disabled={loadingMore} onClick={loadMore}>
                    {loadingMore ? <Loader2 className="animate-spin" /> : null} Load more ({total - items.length} remaining)
                  </Button>
                  <p className="text-[8px] leading-3 text-faint">Search and filters cover loaded incidents. Load more to include older incidents.</p>
                </div>
              )}
              {loadError && <div role="alert" className="mt-1 text-red">{loadError}</div>}
            </div>
          </aside>

          {selected && (
            <main id="main-content" tabIndex={-1} className="min-h-0 overflow-auto">
              <div className="mx-auto max-w-4xl p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      {canRespond ? <select aria-label="Incident severity" value={selected.severity} disabled={statusUpdating?.startsWith("severity:")} onChange={(event) => updateSeverity(event.target.value as StoredIncident["severity"])} className="h-6 rounded border border-line bg-[#080b0f] px-1 text-[9px] text-muted">{["critical", "high", "medium", "low", "info"].map((severity) => <option key={severity} value={severity}>{severity}</option>)}</select> : <Badge variant={severityVariant(selected.severity)}>{selected.severity}</Badge>}
                      <Badge variant="outline">{selected.source}</Badge>
                      <Badge variant="outline">{selected.platform}</Badge>
                      <span className="mono text-[9px] text-faint">{selected.occurrences} occurrences · {selected.status}</span>
                      <span className={`mono text-[9px] ${priorityClass(scoreIncidentPriority(selected).band)}`}>{scoreIncidentPriority(selected).band} · {scoreIncidentPriority(selected).score}</span>
                    </div>
                    <h1 className="mt-2 text-xl font-semibold tracking-[-0.02em] text-ink">{selected.title}</h1>
                    <div className="mono mt-1 text-[9px] text-faint">{selected.service ?? "unknown service"} · {selected.repositoryHint ?? "no repository hint"} · last seen {new Date(selected.lastSeenAt).toLocaleString()}</div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {!selected.acknowledgedAt && (
                      <Button aria-label="Acknowledge incident" variant="amber" size="sm" disabled={!canRespond || statusUpdating !== null} onClick={acknowledgeSelected}>
                        {statusUpdating === "acknowledge" ? <Loader2 className="animate-spin" /> : <ShieldCheck />} Acknowledge
                      </Button>
                    )}
                    {(["triaged", "investigating", "resolved", "ignored"] as const).map((status) => (
                      <Button key={status} aria-pressed={selected.status === status} variant={selected.status === status ? "amber" : "secondary"} size="sm" disabled={!canRespond || statusUpdating !== null} onClick={() => updateStatus(status)}>
                        {statusUpdating === status ? <Loader2 className="animate-spin" /> : null}{status}
                      </Button>
                    ))}
                    {role === "admin" && <Button variant="secondary" size="sm" onClick={startHuse}>Start Huse</Button>}
                    <Button variant="secondary" size="sm" onClick={copyBrief}>{copied ? <Check className="text-green" /> : <Clipboard />} {copied ? "Copied" : "Copy brief"}</Button>
                    <Button variant="secondary" size="sm" disabled={!canRespond || notifyState !== null} onClick={previewNotifications}>{notifyState === "previewing…" ? <Loader2 className="animate-spin" /> : <ShieldCheck />} Preview notify</Button>
                    {notifyDecision && notifyDecision.decision !== "suppress" && <Button variant="amber" size="sm" disabled={!canRespond || notifyState === "sending…"} onClick={notifySinks}>{notifyState === "sending…" ? <Loader2 className="animate-spin" /> : null} {notifyDecision.decision === "approval-required" ? "Approve and send" : "Send"}</Button>}
                    <Button asChild variant="amber" size="sm"><Link href={`/?intake=${selected.id}`}>Investigate</Link></Button>
                  </div>
                </div>

                {actionError && <div role="alert" className="mt-3 rounded border border-red/25 bg-red/[0.06] p-2 text-[10px] text-red">{actionError}</div>}
                {huseMessage && <div role="status" className="mt-3 rounded border border-line bg-[#0a0d12] p-2 text-[10px] text-green">{huseMessage}</div>}
                {notifyDecision && <div aria-live="polite" className="mt-3 rounded border border-line bg-[#0a0d12] p-2 text-[9px] text-muted"><span className="mono uppercase text-amber">{notifyDecision.decision}</span> · sinks {notifyDecision.sinkIds.join(", ") || "none"} · {notifyDecision.reasons.join("; ")}</div>}
                {!canRespond && <div className="mt-3 rounded border border-amber/25 bg-amber/[0.05] p-2 text-[10px] text-amber">Viewer role: status, grouping and notification changes require a responder or admin session.</div>}

                <section aria-label="On-call lifecycle" className="mt-4 rounded-lg border border-line bg-panel p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-[10px] uppercase tracking-[0.1em] text-faint">On-call lifecycle</h2>
                    <div className="flex items-center gap-1">
                      <Badge variant={selected.acknowledgedAt ? "green" : "amber"}>{selected.acknowledgedAt ? "Acknowledged" : "Unacknowledged"}</Badge>
                      {selected.resolvedAt && <Badge variant="outline">Resolved</Badge>}
                    </div>
                  </div>
                  <div className="mt-2 grid gap-2 sm:grid-cols-2">
                    <div className="rounded border border-line bg-[#0a0d12] p-2">
                      <div className="text-[8px] uppercase tracking-[0.08em] text-faint">Acknowledgement</div>
                      <div className="mono mt-1 text-[9px] text-muted">{selected.acknowledgedAt ? `${selected.acknowledgedBy ?? "responder"} · ${new Date(selected.acknowledgedAt).toLocaleString()}` : "Not acknowledged"}</div>
                    </div>
                    <div className="rounded border border-line bg-[#0a0d12] p-2">
                      <div className="text-[8px] uppercase tracking-[0.08em] text-faint">Resolution</div>
                      <div className="mono mt-1 text-[9px] text-muted">{selected.resolvedAt ? `${selected.resolvedBy ?? "responder"} · ${new Date(selected.resolvedAt).toLocaleString()}` : "Not resolved"}</div>
                    </div>
                  </div>
                  <div className="mt-3 grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
                    <label className="text-[8px] uppercase tracking-[0.08em] text-faint">Escalation target
                      <input aria-label="Escalation target" value={escalationTarget} onChange={(event) => setEscalationTarget(event.target.value)} disabled={!canRespond || statusUpdating !== null} placeholder="secondary@example.com or @team" className="mono mt-1 h-7 w-full rounded border border-line bg-[#080b0f] px-2 text-[9px] text-ink normal-case tracking-normal focus:border-line-strong focus:outline-none" />
                    </label>
                    <label className="text-[8px] uppercase tracking-[0.08em] text-faint">Reason
                      <input aria-label="Escalation reason" value={escalationReason} onChange={(event) => setEscalationReason(event.target.value)} disabled={!canRespond || statusUpdating !== null} placeholder="Optional context" className="mono mt-1 h-7 w-full rounded border border-line bg-[#080b0f] px-2 text-[9px] text-ink normal-case tracking-normal focus:border-line-strong focus:outline-none" />
                    </label>
                    <Button variant="secondary" size="sm" className="self-end" disabled={!canRespond || statusUpdating !== null || !escalationTarget.trim()} onClick={escalateSelected}>
                      {statusUpdating === "escalate" ? <Loader2 className="animate-spin" /> : null} Escalate
                    </Button>
                  </div>
                  <div className="mt-3 border-t border-line pt-2">
                    <div className="text-[8px] uppercase tracking-[0.08em] text-faint">Escalation history</div>
                    {selected.escalations.length > 0 ? (
                      <div className="mt-1 space-y-1">
                        {selected.escalations.slice().reverse().map((escalation, escalationIndex) => (
                          <div key={`${escalation.id}-${escalationIndex}`} className="flex flex-wrap items-center gap-2 rounded border border-line bg-[#0a0d12] px-2 py-1 text-[9px] text-muted">
                            <span className="mono text-faint">{new Date(escalation.at).toLocaleString()}</span>
                            <span className="text-amber">Escalated to {escalation.target}</span>
                            <span className="text-faint">by {escalation.by}</span>
                            {escalation.reason && <span>· {escalation.reason}</span>}
                          </div>
                        ))}
                      </div>
                    ) : <p className="mt-1 text-[9px] text-faint">No escalations recorded.</p>}
                  </div>
                </section>

                <section className="mt-4 rounded-lg border border-line bg-panel p-4">
                  <div className="flex items-center justify-between"><h2 className="text-[10px] uppercase tracking-[0.1em] text-faint">Collaboration</h2><Badge variant="outline">{selected.assignee ?? "unassigned"}</Badge></div>
                  <div className="mt-2 flex gap-2">
                    <input aria-label="Incident assignee" value={assigneeDraft ?? selected.assignee ?? ""} onChange={(event) => setAssigneeDraft(event.target.value)} disabled={!canRespond || collaboration} placeholder="owner@example.com or @team" className="h-8 min-w-0 flex-1 rounded border border-line bg-[#080b0f] px-2 text-[10px] text-ink focus:border-line-strong focus:outline-none" />
                    <Button variant="secondary" size="sm" disabled={!canRespond || collaboration} onClick={() => collaborate({ assignee: (assigneeDraft ?? selected.assignee ?? "").trim() || null })}>Assign</Button>
                  </div>
                  <div className="mt-3 max-h-32 space-y-1 overflow-auto">
                    {selected.notes.length > 0 ? selected.notes.slice().reverse().map((note, noteIndex) => <div key={`${note.id}-${noteIndex}`} className="rounded border border-line bg-[#0a0d12] px-2 py-1.5"><div className="flex justify-between text-[8px] text-faint"><span>{note.by}</span><span>{new Date(note.at).toLocaleString()}</span></div><p className="mt-1 whitespace-pre-wrap text-[9px] leading-4 text-muted">{note.body}</p></div>) : <p className="text-[9px] text-faint">No notes yet.</p>}
                  </div>
                  <div className="mt-3 border-t border-line pt-2">
                    <div className="text-[8px] uppercase tracking-[0.08em] text-faint">Tags</div>
                    <div className="mt-1 flex flex-wrap gap-1">{Object.entries(selected.tags).map(([key, value]) => <span key={key} className="mono flex items-center gap-1 rounded border border-line bg-white/[0.02] px-1.5 py-0.5 text-[8px] text-muted">{key}={value}{canRespond && <button aria-label={`Remove tag ${key}`} disabled={collaboration} onClick={() => collaborate({ removeTags: [key] })} className="text-red">×</button>}</span>)}</div>
                    <div className="mt-1.5 flex gap-1">
                      <input aria-label="Tag key" value={tagKey} onChange={(event) => setTagKey(event.target.value)} placeholder="key" className="h-7 w-24 rounded border border-line bg-[#080b0f] px-1.5 text-[9px] text-ink focus:border-line-strong focus:outline-none" />
                      <input aria-label="Tag value" value={tagValue} onChange={(event) => setTagValue(event.target.value)} placeholder="value" className="h-7 min-w-0 flex-1 rounded border border-line bg-[#080b0f] px-1.5 text-[9px] text-ink focus:border-line-strong focus:outline-none" />
                      <Button variant="secondary" size="sm" disabled={!canRespond || collaboration || !tagKey.trim()} onClick={() => collaborate({ tags: { [tagKey]: tagValue } })}>Add</Button>
                    </div>
                  </div>
                  <div className="mt-2 flex gap-2">
                    <textarea aria-label="Incident note" value={noteDraft} onChange={(event) => setNoteDraft(event.target.value)} disabled={!canRespond || collaboration} rows={2} placeholder="Add investigation notes…" className="min-w-0 flex-1 resize-none rounded border border-line bg-[#080b0f] px-2 py-1.5 text-[10px] text-ink focus:border-line-strong focus:outline-none" />
                    <Button variant="secondary" size="sm" disabled={!canRespond || collaboration || !noteDraft.trim()} onClick={() => collaborate({ note: noteDraft.trim() })}>Add note</Button>
                  </div>
                </section>

                <section className="mt-4 rounded-lg border border-line bg-panel p-4">
                  <div className="flex items-center justify-between"><h2 className="text-[10px] uppercase tracking-[0.1em] text-faint">Incident timeline</h2><Badge variant="outline">{timeline.length} events</Badge></div>
                  <div className="mt-2 max-h-56 space-y-1 overflow-auto">
                    {timeline.length ? timeline.map((item, timelineIndex) => <div key={`${item.id}-${timelineIndex}`} className="grid gap-1 rounded border border-line bg-[#0a0d12] px-2 py-1.5 text-[9px] sm:grid-cols-[90px_80px_minmax(0,1fr)]"><span className="mono text-faint">{new Date(item.at).toLocaleString()}</span><span className={item.kind === "note" ? "text-cyan" : item.kind === "signal" ? "text-amber" : "text-green"}>{item.kind}</span><span className="text-muted"><span className="mono text-faint">{item.actor} </span>{item.text}</span></div>) : <p className="text-[9px] text-faint">No timeline events recorded.</p>}
                  </div>
                </section>

                <section className="mt-4 rounded-lg border border-line bg-panel p-4">
                  <div className="flex items-center justify-between"><h2 className="text-[10px] uppercase tracking-[0.1em] text-faint">Grouping</h2><span className="mono text-[8px] text-faint">{selected.events.length} recorded events</span></div>
                  <div className="mt-2 max-h-44 space-y-1 overflow-auto">
                    {selected.events.length > 0 ? selected.events.map((event, eventIndex) => (
                      <label key={`${event.id}-${eventIndex}`} className="flex items-center gap-2 rounded border border-line bg-[#0a0d12] px-2 py-1 text-[9px]">
                        <input type="checkbox" aria-label={`Select event ${event.id}`} checked={selectedEventIds.includes(event.id)} onChange={(change) => setSelectedEventIds((current) => change.target.checked ? [...current, event.id] : current.filter((id) => id !== event.id))} disabled={!canRespond || grouping} className="accent-amber" />
                        <span className="mono text-muted">{event.id}</span>
                        <span className="text-faint">{event.externalId}</span>
                        <span className="ml-auto mono text-faint">{new Date(event.at).toLocaleTimeString()}</span>
                      </label>
                    )) : <p className="text-[9px] text-faint">No event-level identity is available for this incident.</p>}
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <Button variant="secondary" size="sm" disabled={!canRespond || grouping || selectedEventIds.length === 0} onClick={splitSelected}>{grouping ? <Loader2 className="animate-spin" /> : null} Split selected ({selectedEventIds.length})</Button>
                    <select aria-label="Merge target" value={mergeTargetId} onChange={(event) => setMergeTargetId(event.target.value)} disabled={!canRespond || grouping} className="h-7 rounded border border-line bg-[#080b0f] px-2 text-[9px] text-muted">
                      <option value="">Merge this incident into…</option>
                      {items.filter((incident) => incident.id !== selected.id).map((incident) => <option key={incident.id} value={incident.id}>{incident.id} · {incident.title.slice(0, 48)}</option>)}
                    </select>
                    <Button variant="secondary" size="sm" disabled={!canRespond || grouping || !mergeTargetId} onClick={mergeInto}>Merge</Button>
                  </div>
                </section>

                <section className="mt-4 rounded-lg border border-line bg-panel p-4">
                  <h2 className="text-[10px] uppercase tracking-[0.1em] text-faint">Report</h2>
                  <p className="mt-2 whitespace-pre-wrap text-[12px] leading-5 text-muted">{selected.description || "No description was supplied."}</p>
                  {selected.stackTrace && (
                    <div className="mt-4 overflow-hidden rounded border border-line bg-[#080b0f]">
                      <div className="border-b border-line px-3 py-2 text-[9px] uppercase tracking-[0.08em] text-faint">Stack trace</div>
                      <pre className="mono max-h-72 overflow-auto whitespace-pre-wrap p-3 text-[10px] leading-4 text-muted">{selected.stackTrace}</pre>
                    </div>
                  )}
                </section>

                {symbolication && (
                  <section className="mt-4 rounded-lg border border-line bg-panel p-4">
                    <div className="flex items-center justify-between"><h2 className="text-[10px] uppercase tracking-[0.1em] text-faint">Symbolication plan</h2><Badge variant="outline">{symbolication.platform} · {symbolication.frames.length} frames</Badge></div>
                    <div className="mt-2 rounded border border-amber/20 bg-amber/[0.04] p-2 text-[9px] leading-4 text-amber">{symbolication.requirements[0]?.name}: {symbolication.requirements[0]?.detail}</div>
                    <div className="mt-2 max-h-44 space-y-1 overflow-auto">
                      {symbolication.frames.slice(0, 12).map((frame) => (
                        <div key={frame.index} className="grid gap-1 rounded border border-line bg-[#0a0d12] px-2 py-1 text-[9px] md:grid-cols-[180px_minmax(0,1fr)]">
                          <span className="mono truncate text-muted">{frame.functionName}</span>
                          <span className="mono truncate text-faint">{frame.file ?? "native frame"}{frame.line ? `:${frame.line}` : ""} · {frame.resolved ? "resolved" : frame.reason}</span>
                        </div>
                      ))}
                    </div>
                  </section>
                )}

                <div className="mt-4 grid gap-4 lg:grid-cols-2">
                  <section className="rounded-lg border border-line bg-panel p-4">
                    <h2 className="text-[10px] uppercase tracking-[0.1em] text-faint">Triage</h2>
                    <div className="mt-2 grid grid-cols-2 gap-2">
                      <Triage label="mobile signal" value={selected.triage.likelyMobile ? "yes" : "no"} />
                      <Triage label="stack trace" value={selected.triage.hasStackTrace ? "yes" : "no"} />
                      <Triage label="human review" value={selected.triage.requiresHumanReview ? "required" : "optional"} />
                      <Triage label="dedupe" value={selected.triage.dedupeConfidence} />
                    </div>
                    <div className="mt-3 flex flex-wrap gap-1">{selected.triage.signalKinds.map((kind) => <Badge key={kind} variant="outline">{kind}</Badge>)}</div>
                    <div className="mt-3 text-[9px] uppercase tracking-[0.08em] text-faint">Suggested investigation brief</div>
                    <pre className="mono mt-1 max-h-52 overflow-auto whitespace-pre-wrap rounded border border-line bg-[#080b0f] p-2 text-[9px] leading-4 text-muted">{selected.triage.suggestedQuery}</pre>
                  </section>

                  <section className="rounded-lg border border-line bg-panel p-4">
                    <h2 className="text-[10px] uppercase tracking-[0.1em] text-faint">Provenance</h2>
                    <dl className="mt-2 space-y-2 text-[10px]">
                      <Row label="incident" value={selected.id} mono />
                      <Row label="external" value={selected.externalId} mono />
                      <Row label="fingerprint" value={selected.fingerprint ?? "none"} mono />
                      <Row label="release" value={selected.release ?? "unknown"} />
                      <Row label="environment" value={selected.environment ?? "unknown"} />
                      <Row label="raw hash" value={selected.rawPayloadHash} mono />
                    </dl>
                    <div className="mt-3 flex flex-wrap gap-1">
                      {Object.entries(selected.tags).map(([key, value]) => <span key={key} className="mono rounded border border-line bg-white/[0.02] px-1.5 py-0.5 text-[8px] text-faint">{key}={value}</span>)}
                    </div>
                    {selected.links.length > 0 && <div className="mt-3 space-y-1 border-t border-line pt-2">{selected.links.map((link) => <a key={link.url} href={link.url} target="_blank" rel="noreferrer" className="flex items-center gap-1 text-[9px] text-cyan hover:underline">{link.label} <ExternalLink className="size-2.5" /></a>)}</div>}
                  </section>
                </div>
              </div>
            </main>
          )}
        </div>
      )}
    </div>
  );
}

function EmptyInbox() {
  return (
    <main id="main-content" tabIndex={-1} className="flex flex-1 items-center justify-center p-6">
      <div className="max-w-xl text-center">
        <Inbox className="mx-auto size-9 text-faint" />
        <h1 className="mt-3 text-[16px] font-medium text-ink">No incident signals yet</h1>
        <p className="mt-1 text-[11px] leading-4 text-muted">Send an authenticated Sentry, Datadog, PagerDuty, GitHub, Crashlytics, OpenTelemetry, or generic report to the webhook.</p>
        <div className="mt-4 rounded border border-line bg-[#080b0f] p-3 text-left">
          <div className="flex items-center gap-1.5 text-[9px] uppercase tracking-[0.08em] text-faint"><TerminalSquare className="size-3" /> Ingestion endpoint</div>
          <pre className="mono mt-2 overflow-x-auto text-[9px] leading-4 text-muted">{`POST /api/webhooks/incidents?source=sentry\nAuthorization: Bearer $CAUSEHOUND_WEBHOOK_SECRET\nContent-Type: application/json`}</pre>
        </div>
        <p className="mt-3 text-[9px] text-faint">Automatic Savant analysis is intentionally off. A webhook stores a normalized, redacted signal for review.</p>
      </div>
    </main>
  );
}

function Triage({ label, value }: { label: string; value: string }) {
  return <div className="rounded border border-line bg-[#0a0d12] p-2"><div className="text-[8px] uppercase text-faint">{label}</div><div className="mono mt-0.5 text-[10px] text-muted">{value}</div></div>;
}

function Row({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return <div className="flex items-start gap-2"><dt className="w-20 shrink-0 text-faint">{label}</dt><dd className={cn("min-w-0 break-all text-muted", mono && "mono text-[9px]")}>{value}</dd></div>;
}

const SAVED_VIEWS_KEY = "causehound.inbox.views.v1";
const SAVED_VIEWS_EVENT = "causehound-saved-views";
function subscribeSavedViews(callback: () => void): () => void {
  window.addEventListener("storage", callback);
  window.addEventListener(SAVED_VIEWS_EVENT, callback);
  return () => { window.removeEventListener("storage", callback); window.removeEventListener(SAVED_VIEWS_EVENT, callback); };
}
function savedViewsSnapshot(): string { return window.localStorage.getItem(SAVED_VIEWS_KEY) ?? "[]"; }
function serverSavedViewsSnapshot(): string { return "[]"; }
