"use client";

import { useState } from "react";
import { Loader2, Play } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

export function HuseStart({ tenant, huseWorker }: { tenant: string; huseWorker: boolean }) {
  const [incidentId, setIncidentId] = useState("");
  const [analysisPath, setAnalysisPath] = useState("");
  const [starting, setStarting] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function start(event: React.FormEvent) {
    event.preventDefault();
    setStarting(true);
    setError(null);
    setMessage(null);
    try {
      const response = await fetch("/api/admin/huse/start", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          incidentId: incidentId.trim(),
          tenant,
          ...(analysisPath.trim() ? { analysisPath: analysisPath.trim() } : {})
        })
      });
      const body = await response.json() as { job?: { id: string }; error?: string };
      if (!response.ok || !body.job) throw new Error(body.error ?? `Start failed with ${response.status}`);
      setMessage(huseWorker
        ? `Queued Huse job ${body.job.id}. The application worker will claim it.`
        : `Queued Huse job ${body.job.id}. Run huse worker --analysis <file> so a worker can claim it.`);
      setIncidentId("");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setStarting(false);
    }
  }

  return (
    <section className="panel rounded-lg p-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-[12px] font-medium text-ink">Start Huse</h2>
        <Badge variant="outline">admin · {tenant}</Badge>
      </div>
      <p className="mt-1 text-[10px] text-faint">{huseWorker ? "Queue an investigation for this tenant. The application worker claims the job and uses the optional analysis path, a matching cached analysis, or CAUSEHOUND_HUSE_ANALYSIS_DIR." : "Queue an investigation for this tenant. Run a worker separately with `huse worker`."}</p>
      <form onSubmit={start} className="mt-3 grid gap-2 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
        <label className="text-[9px] uppercase tracking-[0.08em] text-faint">
          Incident ID
          <input value={incidentId} onChange={(event) => setIncidentId(event.target.value)} required placeholder="incident identifier" className="mt-1 h-8 w-full rounded border border-line bg-[#080b0f] px-2 text-[10px] text-ink normal-case tracking-normal focus:border-line-strong focus:outline-none" />
        </label>
        <label className="text-[9px] uppercase tracking-[0.08em] text-faint">
          Analysis path (optional)
          <input value={analysisPath} onChange={(event) => setAnalysisPath(event.target.value)} placeholder="path inside CAUSEHOUND_ROOT" className="mt-1 h-8 w-full rounded border border-line bg-[#080b0f] px-2 text-[10px] text-ink normal-case tracking-normal focus:border-line-strong focus:outline-none" />
        </label>
        <Button type="submit" variant="amber" size="sm" className="self-end" disabled={starting || !incidentId.trim()}>
          {starting ? <Loader2 className="animate-spin" /> : <Play />} Start
        </Button>
      </form>
      {message && <div role="status" className="mt-2 text-[9px] text-green">{message}</div>}
      {error && <div role="alert" className="mt-2 text-[9px] text-red">{error}</div>}
    </section>
  );
}
