"use client";

import { useState } from "react";
import { Download, Loader2, RotateCcw, ShieldAlert } from "lucide-react";
import { Button } from "@/components/ui/button";

export function TenantDataControls({ tenant, archives, keyCount, ledger, canAttest }: { tenant: string; archives: Array<{ id: string; archivedAt: string; documentCount: number }>; keyCount: number; ledger: { valid: boolean; entries: number; errors: string[] }; canAttest: boolean }) {
  const [confirmation, setConfirmation] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [restoring, setRestoring] = useState<string | null>(null);
  const [archiveMessage, setArchiveMessage] = useState<string | null>(null);
  async function remove() {
    setDeleting(true);
    setMessage(null);
    try {
      const response = await fetch("/api/admin/tenant/delete", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ confirm: confirmation }) });
      const body = await response.json() as { deleted?: number; archivePath?: string | null; stores?: Record<string, { status: string }>; error?: string };
      if (!response.ok) throw new Error(body.error ?? `Delete failed with ${response.status}`);
      const retained = Object.values(body.stores ?? {}).filter((item) => item.status === "retained").length;
      const failed = Object.values(body.stores ?? {}).filter((item) => item.status === "failed").length;
      setMessage(`Deleted ${body.deleted ?? 0} record(s). Retained ${retained}; failed ${failed}. Archive: ${body.archivePath ?? "none"}`);
      setConfirmation("");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : String(error));
    } finally {
      setDeleting(false);
    }
  }
  async function restoreArchive(id: string) {
    setRestoring(id);
    setArchiveMessage(null);
    try {
      const response = await fetch(`/api/admin/tenant/archives/${encodeURIComponent(id)}`, { method: "POST" });
      const body = await response.json() as { restored?: number; skipped?: number; error?: string };
      if (!response.ok) throw new Error(body.error ?? `Restore failed with ${response.status}`);
      setArchiveMessage(`Restored ${body.restored ?? 0}; skipped ${body.skipped ?? 0}.`);
    } catch (error) { setArchiveMessage(error instanceof Error ? error.message : String(error)); }
    finally { setRestoring(null); }
  }

  return (
    <section className="panel rounded-lg p-4">
      <h2 className="text-[12px] font-medium text-ink">Tenant data controls</h2>
      <p className="mt-1 text-[10px] leading-4 text-faint">Export writes a per-store tenant bundle for incidents, artifacts, causal memory, ledger entries, team mapping, policy and Huse jobs. Delete archives incidents first, removes attributable stores, and reports security or audit records retained for their expiry or retention policy.</p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Button asChild variant="secondary" size="sm"><a href="/api/admin/tenant/export"><Download /> Export tenant data</a></Button>
        <Button asChild variant="ghost" size="sm"><a href="/api/admin/audit/export?format=markdown">Audit MD</a></Button>
        <Button asChild variant="ghost" size="sm"><a href="/api/admin/audit/export?format=json">Audit JSON</a></Button>
        {keyCount > 1 && <Button variant="secondary" size="sm" onClick={async () => {
          if (!window.confirm(`Re-encrypt inbox records with the primary key? ${keyCount} keys are configured.`)) return;
          const response = await fetch("/api/admin/rotate-keys", { method: "POST" });
          const body = await response.json() as { rotated?: number; error?: string };
          setMessage(response.ok ? `Re-encrypted ${body.rotated ?? 0} incident(s) with the primary key.` : body.error ?? "Key rotation failed.");
        }}>Re-encrypt with primary key</Button>}
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded border border-line bg-[#0a0d12] p-2">
        <div className="flex items-center gap-2"><span className="text-[9px] uppercase tracking-[0.08em] text-faint">Evidence ledger</span><span className={ledger.valid ? "text-[9px] text-green" : "text-[9px] text-red"}>{ledger.valid ? "verified" : "invalid"}</span><span className="mono text-[8px] text-faint">{ledger.entries} entries</span></div>
        {canAttest ? <a href="/api/admin/ledger/attestation" className="text-[9px] text-cyan hover:underline">Download signed attestation</a> : <span className="text-[8px] text-faint">Signing key not configured</span>}
      </div>
      {ledger.errors.length > 0 && <div className="mt-1 text-[8px] text-red">{ledger.errors.slice(0, 3).join(" · ")}</div>}
      {archives.length > 0 && <div className="mt-3 rounded border border-line bg-[#0a0d12] p-2">
        <div className="text-[9px] uppercase tracking-[0.08em] text-faint">Archived bundles</div>
        <div className="mt-1.5 space-y-1">{archives.map((archive) => <div key={archive.id} className="flex items-center gap-2"><a href={`/api/admin/tenant/archives/${encodeURIComponent(archive.id)}`} className="mono flex min-w-0 flex-1 items-center justify-between gap-2 text-[8px] text-cyan hover:underline"><span className="truncate">{archive.id}</span><span className="shrink-0 text-faint">{archive.documentCount} · {archive.archivedAt.slice(0, 19)}</span></a><Button variant="ghost" size="sm" disabled={restoring !== null} onClick={() => restoreArchive(archive.id)}>{restoring === archive.id ? <Loader2 className="animate-spin" /> : <RotateCcw />} Restore</Button></div>)}</div>
        {archiveMessage && <div className="mono mt-1 text-[8px] text-muted">{archiveMessage}</div>}
      </div>}
      <div className="mt-4 rounded border border-red/20 bg-red/[0.04] p-3">
        <div className="flex items-center gap-1.5 text-[10px] font-medium text-red"><ShieldAlert className="size-3.5" /> Delete active tenant data</div>
        <p className="mt-1 text-[9px] text-faint">Type <span className="mono text-muted">{tenant}</span> to confirm.</p>
        <div className="mt-2 flex gap-2">
          <input aria-label="Tenant deletion confirmation" value={confirmation} onChange={(event) => setConfirmation(event.target.value)} className="h-8 min-w-0 flex-1 rounded border border-line bg-[#080b0f] px-2 text-[10px] text-ink focus:border-line-strong focus:outline-none" />
          <Button variant="destructive" size="sm" disabled={confirmation !== tenant || deleting} onClick={remove}>{deleting ? <Loader2 className="animate-spin" /> : null} Delete</Button>
        </div>
      </div>
      {message && <div className="mono mt-2 text-[9px] text-muted">{message}</div>}
    </section>
  );
}
