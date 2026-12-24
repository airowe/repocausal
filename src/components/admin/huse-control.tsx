"use client";

import { useState } from "react";
import { Loader2, Pause, Play } from "lucide-react";
import type { QueueControl } from "@/lib/jobs/control";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

export function HuseControl({ initial }: { initial: QueueControl }) {
  const [control, setControl] = useState(initial);
  const [reason, setReason] = useState(initial.reason ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function change(paused: boolean) {
    setSaving(true);
    setError(null);
    try {
      const response = await fetch("/api/admin/huse/control", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ paused, reason: reason || undefined }) });
      const body = await response.json() as { control?: QueueControl; error?: string };
      if (!response.ok || !body.control) throw new Error(body.error ?? `Update failed with ${response.status}`);
      setControl(body.control);
    } catch (caught) { setError(caught instanceof Error ? caught.message : String(caught)); }
    finally { setSaving(false); }
  }
  return (
    <section className="panel rounded-lg p-4">
      <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-[12px] font-medium text-ink">Huse queue control</h2><Badge variant={control.paused ? "amber" : "green"}>{control.paused ? "paused" : "accepting"}</Badge></div>
      <p className="mt-1 text-[10px] text-faint">Accepting means new jobs can be claimed. Pause prevents workers from claiming new jobs. Active jobs continue until their drain timeout. A worker process is still required: run `huse worker --analysis &lt;file&gt;`.</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <input aria-label="Pause reason" value={reason} onChange={(event) => setReason(event.target.value)} placeholder="Optional pause reason" className="h-8 min-w-56 flex-1 rounded border border-line bg-[#080b0f] px-2 text-[10px] text-ink focus:border-line-strong focus:outline-none" />
        <Button variant={control.paused ? "secondary" : "amber"} size="sm" disabled={saving} onClick={() => change(!control.paused)}>{saving ? <Loader2 className="animate-spin" /> : control.paused ? <Play /> : <Pause />} {control.paused ? "Resume" : "Pause"}</Button>
      </div>
      <div className="mono mt-2 text-[8px] text-faint">{control.actor ? `last change by ${control.actor} at ${new Date(control.updatedAt).toLocaleString()}` : "No operator override recorded."}</div>
      {error && <div className="mt-2 text-[9px] text-red">{error}</div>}
    </section>
  );
}
