"use client";

import { useState } from "react";
import { Check, Loader2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

export interface HuseApproval { incidentId: string; tenant: string; jobId: string; updatedAt: string }

export function HuseApprovals({ initial }: { initial: HuseApproval[] }) {
  const [approvals, setApprovals] = useState(initial);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  async function approve(item: HuseApproval) {
    setBusy(item.jobId);
    setError(null);
    try {
      const response = await fetch("/api/admin/huse/approve", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ incidentId: item.incidentId, tenant: item.tenant }) });
      const body = await response.json() as { error?: string };
      if (!response.ok) throw new Error(body.error ?? `Approval failed with ${response.status}`);
      setApprovals((current) => current.filter((candidate) => candidate.incidentId !== item.incidentId));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally { setBusy(null); }
  }
  return (
    <section className="panel rounded-lg p-4">
      <div className="flex items-center justify-between"><h2 className="text-[12px] font-medium text-ink">Huse approvals</h2><Badge variant={approvals.length ? "amber" : "outline"}>{approvals.length} waiting</Badge></div>
      <p className="mt-1 text-[10px] text-faint">Publishing waits for an explicit admin approval. Approval creates the next durable Huse job.</p>
      <div className="mt-3 space-y-2">
        {approvals.length ? approvals.map((item) => (
          <div key={`${item.incidentId}-${item.jobId}`} className="flex items-center gap-2 rounded border border-line bg-[#0a0d12] px-2 py-1.5">
            <div className="min-w-0 flex-1"><div className="mono truncate text-[9px] text-muted">{item.incidentId}</div><div className="mono text-[8px] text-faint">{item.jobId.slice(0, 12)} · {new Date(item.updatedAt).toLocaleString()}</div></div>
            <Button variant="amber" size="sm" disabled={busy !== null} onClick={() => approve(item)}>{busy === item.jobId ? <Loader2 className="animate-spin" /> : <Check />} Approve</Button>
          </div>
        )) : <div className="rounded border border-line bg-[#0a0d12] px-3 py-2 text-[9px] text-faint">No Huse approvals are waiting.</div>}
      </div>
      {error && <div className="mt-2 text-[9px] text-red">{error}</div>}
    </section>
  );
}
