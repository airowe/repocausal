"use client";

import { useState } from "react";
import { Check, Loader2, Save } from "lucide-react";
import type { TeamMap } from "@/lib/auth/team-map";
import { Button } from "@/components/ui/button";

export function TeamMapEditor({ initial }: { initial: TeamMap }) {
  const [value, setValue] = useState(JSON.stringify(initial, null, 2));
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  async function save() {
    setSaving(true);
    setMessage(null);
    try {
      const response = await fetch("/api/admin/team-map", { method: "PUT", headers: { "Content-Type": "application/json" }, body: value });
      const body = await response.json() as { error?: string };
      if (!response.ok) throw new Error(body.error ?? `Save failed with ${response.status}`);
      setMessage("Team map saved.");
      setValue(JSON.stringify(body, null, 2));
    } catch (error) {
      setMessage(error instanceof Error ? error.message : String(error));
    } finally {
      setSaving(false);
    }
  }
  return (
    <section className="panel rounded-lg p-4">
      <div className="flex items-center justify-between"><div><h2 className="text-[12px] font-medium text-ink">Team map</h2><p className="mt-1 text-[10px] text-faint">Map OIDC or SAML group names to roles in this tenant. Every saved entry must name the current tenant. The highest matching role wins.</p></div><Button variant="secondary" size="sm" onClick={save} disabled={saving}>{saving ? <Loader2 className="animate-spin" /> : message === "Team map saved." ? <Check className="text-green" /> : <Save />} Save</Button></div>
      <textarea aria-label="Team map JSON" value={value} onChange={(event) => setValue(event.target.value)} rows={10} className="mono mt-3 w-full resize-y rounded border border-line bg-[#080b0f] p-2 text-[9px] leading-4 text-muted focus:border-line-strong focus:outline-none" />
      {message && <div className={message === "Team map saved." ? "mt-2 text-[9px] text-green" : "mt-2 text-[9px] text-red"}>{message}</div>}
    </section>
  );
}
