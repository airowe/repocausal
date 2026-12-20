"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, KeyRound, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";

export function LoginForm({ next, oidcEnabled, samlEnabled }: { next: string; oidcEnabled: boolean; samlEnabled: boolean }) {
  const router = useRouter();
  const [token, setToken] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token })
      });
      const payload = await response.json() as { error?: string };
      if (!response.ok) throw new Error(payload.error ?? `Login failed with ${response.status}`);
      router.replace(next);
      router.refresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setLoading(false);
    }
  }

  return (
    <form onSubmit={submit} className="rounded-xl border border-line bg-panel p-4">
      <label className="block text-[10px] font-medium uppercase tracking-[0.08em] text-faint">
        Access token
        <div className="mt-1 flex h-9 items-center gap-2 rounded border border-line bg-[#080b0f] px-2 focus-within:border-line-strong">
          <KeyRound className="size-3.5 text-faint" />
          <input type="password" value={token} onChange={(event) => setToken(event.target.value)} required autoComplete="current-password" className="min-w-0 flex-1 bg-transparent text-[12px] text-ink focus:outline-none" />
        </div>
      </label>
      {error && <div role="alert" className="mt-3 flex items-start gap-2 rounded border border-red/25 bg-red/[0.06] p-2 text-[10px] leading-4 text-red"><AlertTriangle className="mt-0.5 size-3 shrink-0" /> {error}</div>}
      <Button type="submit" variant="amber" className="mt-4 w-full" disabled={loading || !token}>
        {loading ? <Loader2 className="animate-spin" /> : <KeyRound />} Unlock inbox
      </Button>
      {oidcEnabled && <Button asChild variant="secondary" className="mt-2 w-full"><a href={`/api/auth/oidc/start?next=${encodeURIComponent(next)}`}>Continue with OIDC</a></Button>}
      {samlEnabled && <Button asChild variant="secondary" className="mt-2 w-full"><a href={`/api/auth/saml/login?next=${encodeURIComponent(next)}`}>Continue with SAML</a></Button>}
    </form>
  );
}
