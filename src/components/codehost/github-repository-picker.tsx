"use client";

import { useEffect, useState } from "react";
import { AlertTriangle, Check, Copy, Github, Loader2, Lock, Search } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

interface Repository {
  id: number;
  fullName: string;
  private: boolean;
  url: string;
  defaultBranch: string;
}

interface Installation {
  installationId: number;
  account: string;
  accountType: string;
  repositorySelection: string;
  repositories: Repository[];
}

type PickerData = { configured: true; installations: Installation[] } | { error: string; configured?: boolean };

export function GitHubRepositoryPicker({ installUrl, focusInstallationId }: { installUrl?: string | null; focusInstallationId?: string }) {
  const [data, setData] = useState<PickerData | null>(null);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<{ repository: Repository; installationId: number } | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/codehost/github/repositories", { signal: controller.signal })
      .then(async (response) => ({ ok: response.ok, body: await response.json() as PickerData }))
      .then(({ ok, body }) => { setData(ok ? body : body); })
      .catch((error) => { if (error instanceof Error && error.name !== "AbortError") setData({ error: error.message }); })
      .finally(() => setLoading(false));
    return () => controller.abort();
  }, []);

  async function copy(label: string, value: string) {
    await navigator.clipboard.writeText(value);
    setCopied(label);
    window.setTimeout(() => setCopied(null), 1500);
  }

  if (loading) return <div className="flex items-center gap-2 rounded border border-line bg-panel p-4 text-[11px] text-muted"><Loader2 className="size-3.5 animate-spin text-amber" /> Loading GitHub App installations…</div>;
  if (!data || "error" in data) {
    return (
      <div className="rounded-lg border border-amber/25 bg-amber/[0.04] p-4">
        <div className="flex items-center gap-2 text-[12px] font-medium text-amber"><AlertTriangle className="size-4" /> GitHub App not ready</div>
        <p className="mt-2 text-[11px] leading-5 text-muted">{data && "error" in data ? data.error : "Repository discovery failed."}</p>
        <div className="mono mt-3 rounded border border-line bg-[#080b0f] p-3 text-[9px] leading-4 text-faint">GITHUB_APP_ID=&lt;app id&gt;{`\n`}GITHUB_APP_PRIVATE_KEY=&lt;private key&gt;</div>
        <p className="mt-2 text-[10px] leading-4 text-faint">Install the App on the target account, then reload. The private key stays server-side and is never returned by this page.</p>
      </div>
    );
  }

  const installations = data.installations.map((installation) => ({
    ...installation,
    repositories: installation.repositories.filter((repository) => repository.fullName.toLowerCase().includes(query.toLowerCase()))
  }));
  const total = data.installations.reduce((sum, installation) => sum + installation.repositories.length, 0);

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
      <section className="panel overflow-hidden rounded-lg">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-3 py-2">
          <div className="flex items-center gap-2"><Github className="size-4 text-ink" /><span className="text-[12px] font-medium text-ink">Authorized repositories</span><Badge variant="outline">{total}</Badge>{installUrl && <a href={installUrl} className="text-[9px] text-cyan hover:underline">Install GitHub App</a>}</div>
          <label className="flex h-8 min-w-56 items-center gap-2 rounded border border-line bg-[#090c10] px-2"><Search className="size-3.5 text-faint" /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Filter repositories" className="min-w-0 flex-1 bg-transparent text-[11px] text-ink placeholder:text-faint focus:outline-none" /></label>
        </div>
        <div className="divide-y divide-line">
          {installations.map((installation) => (
            <div key={installation.installationId}>
              <div className={`flex items-center justify-between bg-white/[0.02] px-3 py-2 ${focusInstallationId === String(installation.installationId) ? "border-l-2 border-cyan" : ""}`}><span className="text-[10px] font-medium text-muted">{installation.account} · {installation.accountType}</span><span className="mono text-[8px] text-faint">installation {installation.installationId} · {installation.repositorySelection}</span></div>
              {installation.repositories.map((repository) => (
                <button key={repository.id} onClick={() => setSelected({ repository, installationId: installation.installationId })} className={cn("flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-white/[0.025]", selected?.repository.id === repository.id && "bg-cyan/[0.04]")}>
                  <Github className="size-3.5 text-faint" />
                  <span className="min-w-0 flex-1 truncate text-[11px] text-ink">{repository.fullName}</span>
                  {repository.private && <Lock className="size-3 text-amber" />}
                  <span className="mono text-[9px] text-faint">{repository.defaultBranch}</span>
                </button>
              ))}
              {installation.repositories.length === 0 && <div className="px-3 py-3 text-[10px] text-faint">No repositories match this installation filter.</div>}
            </div>
          ))}
          {total === 0 && <div className="p-6 text-center text-[11px] text-faint">The GitHub App has no repositories installed.</div>}
        </div>
      </section>

      <aside className="panel h-fit rounded-lg p-4">
        <h2 className="text-[12px] font-medium text-ink">Selected repository</h2>
        {selected ? (
          <>
            <div className="mt-3 rounded border border-line bg-[#0a0d12] p-3">
              <div className="flex items-center gap-2"><Github className="size-4 text-ink" /><span className="truncate text-[11px] font-medium text-ink">{selected.repository.fullName}</span>{selected.repository.private && <Lock className="ml-auto size-3 text-amber" />}</div>
              <div className="mono mt-2 text-[9px] text-faint">installation {selected.installationId} · branch {selected.repository.defaultBranch}</div>
            </div>
            <div className="mt-3 space-y-2">
              <Button variant="secondary" size="sm" className="w-full" onClick={() => copy("repository", selected.repository.fullName)}>{copied === "repository" ? <Check className="text-green" /> : <Copy />} {copied === "repository" ? "Copied" : "Copy repository"}</Button>
              <Button variant="secondary" size="sm" className="w-full" onClick={() => copy("installation", String(selected.installationId))}>{copied === "installation" ? <Check className="text-green" /> : <Copy />} {copied === "installation" ? "Copied" : "Copy installation ID"}</Button>
              <a href={selected.repository.url} target="_blank" rel="noreferrer" className="block text-center text-[10px] text-cyan hover:underline">Open on GitHub</a>
            </div>
            <p className="mt-3 text-[9px] leading-4 text-faint">The installation token is minted server-side only when a publication action runs. It is not displayed here.</p>
          </>
        ) : <p className="mt-2 text-[10px] leading-4 text-faint">Select a repository to inspect its installation binding.</p>}
      </aside>
    </div>
  );
}
