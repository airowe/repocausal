"use client";

import { useState } from "react";
import { Check, Loader2, Save } from "lucide-react";
import type { TenantPolicy } from "@/lib/tenants/policy";
import { Button } from "@/components/ui/button";

export function TenantPolicyEditor({ tenant, initial }: { tenant: string; initial: TenantPolicy }) {
  const [region, setRegion] = useState(initial.region ?? "");
  const [retentionDays, setRetentionDays] = useState(initial.retentionDays ? String(initial.retentionDays) : "");
  const [notificationPolicy, setNotificationPolicy] = useState(initial.notificationPolicy ? JSON.stringify(initial.notificationPolicy, null, 2) : "");
  const [allowedProviders, setAllowedProviders] = useState(initial.allowedProviders?.join(", ") ?? "");
  const [maxConcurrentJobs, setMaxConcurrentJobs] = useState(initial.maxConcurrentJobs ? String(initial.maxConcurrentJobs) : "");
  const [webhookRateLimit, setWebhookRateLimit] = useState(initial.webhookRateLimitPerMinute ? String(initial.webhookRateLimitPerMinute) : "");
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  async function save() {
    setSaving(true);
    setMessage(null);
    try {
      const parsedPolicy = notificationPolicy.trim() ? JSON.parse(notificationPolicy) : undefined;
      const response = await fetch("/api/admin/tenant-policy", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ region: region.trim() || undefined, retentionDays: retentionDays ? Number(retentionDays) : undefined, notificationPolicy: parsedPolicy, allowedProviders: allowedProviders.trim() ? allowedProviders.split(",").map((item) => item.trim()).filter(Boolean) : undefined, maxConcurrentJobs: maxConcurrentJobs ? Number(maxConcurrentJobs) : undefined, webhookRateLimitPerMinute: webhookRateLimit ? Number(webhookRateLimit) : undefined }) });
      const body = await response.json() as { error?: string };
      if (!response.ok) throw new Error(body.error ?? `Save failed with ${response.status}`);
      setMessage("Tenant policy saved.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : String(error));
    } finally { setSaving(false); }
  }
  return (
    <section className="panel rounded-lg p-4">
      <div className="flex items-center justify-between"><div><h2 className="text-[12px] font-medium text-ink">Tenant policy · {tenant}</h2><p className="mt-1 text-[10px] text-faint">Optional region routing and inbox retention overrides.</p></div><Button variant="secondary" size="sm" onClick={save} disabled={saving}>{saving ? <Loader2 className="animate-spin" /> : message === "Tenant policy saved." ? <Check className="text-green" /> : <Save />} Save</Button></div>
      <div className="mt-3 grid gap-2 sm:grid-cols-2">
        <label className="text-[9px] uppercase tracking-[0.08em] text-faint">Region<input aria-label="Tenant region" value={region} onChange={(event) => setRegion(event.target.value)} placeholder="default" className="mt-1 h-8 w-full rounded border border-line bg-[#080b0f] px-2 text-[10px] text-ink focus:border-line-strong focus:outline-none" /></label>
        <label className="text-[9px] uppercase tracking-[0.08em] text-faint">Retention days<input aria-label="Tenant retention days" type="number" min={1} max={3650} value={retentionDays} onChange={(event) => setRetentionDays(event.target.value)} placeholder="environment default" className="mt-1 h-8 w-full rounded border border-line bg-[#080b0f] px-2 text-[10px] text-ink focus:border-line-strong focus:outline-none" /></label>
        <label className="text-[9px] uppercase tracking-[0.08em] text-faint sm:col-span-2">Allowed providers<input aria-label="Tenant allowed providers" value={allowedProviders} onChange={(event) => setAllowedProviders(event.target.value)} placeholder="local, oci, revyl" className="mt-1 h-8 w-full rounded border border-line bg-[#080b0f] px-2 text-[10px] text-ink focus:border-line-strong focus:outline-none" /></label>
        <label className="text-[9px] uppercase tracking-[0.08em] text-faint">Maximum concurrent Huse jobs<input aria-label="Tenant maximum concurrent jobs" type="number" min={1} max={64} value={maxConcurrentJobs} onChange={(event) => setMaxConcurrentJobs(event.target.value)} placeholder="16" className="mt-1 h-8 w-full rounded border border-line bg-[#080b0f] px-2 text-[10px] text-ink focus:border-line-strong focus:outline-none" /></label>
        <label className="text-[9px] uppercase tracking-[0.08em] text-faint">Webhook requests per minute<input aria-label="Tenant webhook rate limit" type="number" min={1} value={webhookRateLimit} onChange={(event) => setWebhookRateLimit(event.target.value)} placeholder="120" className="mt-1 h-8 w-full rounded border border-line bg-[#080b0f] px-2 text-[10px] text-ink focus:border-line-strong focus:outline-none" /></label>
      </div>
      <label className="mt-3 block text-[9px] uppercase tracking-[0.08em] text-faint">Notification policy JSON override<textarea aria-label="Tenant notification policy" value={notificationPolicy} onChange={(event) => setNotificationPolicy(event.target.value)} rows={6} placeholder='Leave empty to use the global policy. Example: {"defaultAction":"suppress","rules":[]}' className="mono mt-1 w-full resize-y rounded border border-line bg-[#080b0f] p-2 text-[9px] leading-4 text-muted focus:border-line-strong focus:outline-none" /></label>
      {message && <div className={message === "Tenant policy saved." ? "mt-2 text-[9px] text-green" : "mt-2 text-[9px] text-red"}>{message}</div>}
    </section>
  );
}
