"use client";

import { Fragment, useState } from "react";
import { ChevronDown, Loader2, RotateCcw, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";

export interface HuseActivityItem {
  id: string;
  stage: string;
  status: string;
  attempts: number;
  updatedAt: string;
  lastError: string | null;
  payload?: unknown;
  result?: unknown;
  availableAt?: string;
  leaseUntil?: string | null;
  lockedBy?: string | null;
  priority: number;
}

export function HuseActivity({ items, counts }: { items: HuseActivityItem[]; counts: Record<string, number> }) {
  const [expanded, setExpanded] = useState<string | null>(null);
  const [retrying, setRetrying] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  async function cancel(item: HuseActivityItem) {
    if (!window.confirm(`Cancel job ${item.id}?`)) return;
    setCancelling(item.id);
    setMessage(null);
    try {
      const response = await fetch(`/api/admin/huse/jobs/${item.id}/cancel`, { method: "POST" });
      const body = await response.json() as { job?: { id: string }; error?: string };
      if (!response.ok) throw new Error(body.error ?? `Cancel failed with ${response.status}`);
      setMessage(`Cancelled ${body.job?.id ?? item.id}`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : String(error));
    } finally { setCancelling(null); }
  }

  async function retry(item: HuseActivityItem) {
    setRetrying(item.id);
    setMessage(null);
    try {
      const response = await fetch(`/api/admin/huse/jobs/${item.id}/retry`, { method: "POST" });
      const body = await response.json() as { job?: { id: string }; error?: string };
      if (!response.ok) throw new Error(body.error ?? `Retry failed with ${response.status}`);
      setMessage(`Queued retry ${body.job?.id ?? ""}`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : String(error));
    } finally { setRetrying(null); }
  }
  return (
    <section className="panel rounded-lg p-4">
      <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-[12px] font-medium text-ink">Huse activity</h2><div className="flex flex-wrap gap-1">{["queued", "running", "succeeded", "dead"].map((status) => <Badge key={status} variant={status === "dead" ? "red" : status === "running" ? "amber" : status === "succeeded" ? "green" : "outline"}>{status} {counts[status] ?? 0}</Badge>)}</div></div>
      <p className="mt-1 text-[10px] text-faint">Durable stage transitions for this tenant. Expand a row to inspect its persisted state.</p>
      <div className="mt-3 overflow-auto">
        {items.length ? (
          <table className="w-full min-w-[620px] text-left text-[9px]">
            <thead className="text-faint"><tr><th className="py-1 font-medium">Stage</th><th className="py-1 font-medium">Status</th><th className="py-1 text-right font-medium">P</th><th className="py-1 text-right font-medium">Attempts</th><th className="py-1 text-right font-medium">Updated</th><th className="py-1 font-medium">Error</th><th /></tr></thead>
            <tbody>{items.map((item) => (
              <Fragment key={item.id}>
                <tr className="cursor-pointer border-t border-line/70 hover:bg-white/[0.02]" onClick={() => setExpanded((value) => value === item.id ? null : item.id)}>
                  <td className="mono py-1.5 text-muted">{item.stage}</td>
                  <td className="py-1.5"><Badge variant={item.status === "succeeded" ? "green" : item.status === "dead" ? "red" : item.status === "running" ? "amber" : "outline"}>{item.status}</Badge></td>
                  <td className="mono py-1.5 text-right text-amber">{item.priority}</td>
                  <td className="mono py-1.5 text-right text-faint">{item.attempts}</td>
                  <td className="mono py-1.5 text-right text-faint">{new Date(item.updatedAt).toLocaleString()}</td>
                  <td className="max-w-[220px] truncate py-1.5 text-red" title={item.lastError ?? ""}>{item.lastError ?? ""}</td>
                  <td className="py-1.5 text-faint"><ChevronDown className={expanded === item.id ? "size-3 rotate-180" : "size-3"} /></td>
                </tr>
                {expanded === item.id && <tr className="border-t border-line/40 bg-[#080b0f]"><td colSpan={6} className="p-2"><div className="mono grid gap-1 text-[8px] text-faint sm:grid-cols-3"><span>job {item.id}</span><span>available {item.availableAt ?? "-"}</span><span>lease {item.leaseUntil ?? "-"} {item.lockedBy ?? ""}</span></div>{["dead", "failed"].includes(item.status) && <Button variant="secondary" size="sm" className="mt-2" disabled={retrying !== null || cancelling !== null} onClick={() => retry(item)}>{retrying === item.id ? <Loader2 className="animate-spin" /> : <RotateCcw />} Retry job</Button>}
                {["queued", "running"].includes(item.status) && <Button variant="destructive" size="sm" className="mt-2" disabled={retrying !== null || cancelling !== null} onClick={() => cancel(item)}>{cancelling === item.id ? <Loader2 className="animate-spin" /> : <XCircle />} Cancel job</Button>}{message && <span className="mono ml-2 text-[8px] text-muted">{message}</span>}<pre className="mono mt-2 max-h-52 overflow-auto whitespace-pre-wrap rounded border border-line bg-black/20 p-2 text-[8px] leading-4 text-muted">{JSON.stringify({ payload: item.payload, result: item.result, lastError: item.lastError }, null, 2)}</pre></td></tr>}
              </Fragment>
            ))}</tbody>
          </table>
        ) : <div className="rounded border border-line bg-[#0a0d12] px-3 py-2 text-[9px] text-faint">No Huse jobs recorded for this tenant.</div>}
      </div>
    </section>
  );
}
