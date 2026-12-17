"use client";

import { useState } from "react";
import { Check, Clipboard, GitCommitHorizontal, GitPullRequestArrow, ShieldCheck, Users } from "lucide-react";
import type { OwnershipReport } from "@/lib/ownership/ownership";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

export function OwnershipPanel({ ownership }: { ownership?: OwnershipReport | null }) {
  const [copied, setCopied] = useState(false);
  if (!ownership) return <div className="flex h-full items-center justify-center p-6 text-center"><div><Users className="mx-auto size-8 text-faint" /><h3 className="mt-3 text-[13px] font-medium text-ink">Ownership unavailable</h3><p className="mt-1 max-w-md text-[11px] text-muted">This replay has no readable Git worktree, or blame failed for the diagnosed range.</p></div></div>;
  return (
    <div className="h-full overflow-auto p-4">
      <div className="mx-auto max-w-5xl space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div><div className="flex items-center gap-2"><Users className="size-4 text-amber" /><h2 className="text-[14px] font-medium text-ink">Ownership and rollback</h2><Badge variant="outline">{ownership.owners.length} blame owners</Badge></div><p className="mono mt-1 text-[10px] text-muted">{ownership.filePath}:{ownership.startLine}-{ownership.endLine}</p></div>
          <Button variant="secondary" size="sm" onClick={async () => { await navigator.clipboard.writeText(ownership.notification.body); setCopied(true); window.setTimeout(() => setCopied(false), 1500); }}>{copied ? <Check className="text-green" /> : <Clipboard />} {copied ? "Copied" : "Copy notification"}</Button>
        </div>
        <div className="grid gap-4 lg:grid-cols-2">
          <section className="panel rounded-lg p-4"><h3 className="flex items-center gap-2 text-[11px] font-medium text-ink"><ShieldCheck className="size-3.5 text-green" /> Code owners</h3><div className="mt-2 flex flex-wrap gap-1">{ownership.codeOwners.length > 0 ? ownership.codeOwners.map((owner) => <Badge key={owner} variant="green">{owner}</Badge>) : <span className="text-[10px] text-faint">No CODEOWNERS rule matched.</span>}</div><div className="mt-4 space-y-2">{ownership.owners.map((owner) => <div key={owner.email} className="flex items-center justify-between rounded border border-line bg-[#0a0d12] px-2 py-1.5"><div className="min-w-0"><div className="truncate text-[10px] text-muted">{owner.name}</div><div className="mono truncate text-[8px] text-faint">{owner.email}</div></div><div className="mono shrink-0 text-right text-[8px] text-faint">{owner.lines} lines<br />{owner.commits} commits</div></div>)}</div></section>
          <section className="panel rounded-lg p-4"><h3 className="flex items-center gap-2 text-[11px] font-medium text-ink"><GitPullRequestArrow className="size-3.5 text-cyan" /> Rollback candidates</h3><div className="mt-2 space-y-2">{ownership.rollback.map((candidate) => <div key={candidate.sha} className="rounded border border-line bg-[#0a0d12] p-2"><div className="flex items-center gap-2"><Badge variant={candidate.risk === "high" ? "red" : candidate.risk === "medium" ? "amber" : "green"}>{candidate.risk}</Badge><span className="mono text-[9px] text-muted">{candidate.sha.slice(0, 12)}</span><span className="truncate text-[9px] text-faint">{candidate.summary}</span></div><div className="mono mt-1.5 overflow-x-auto rounded bg-black/20 px-1.5 py-1 text-[8px] text-cyan">{candidate.command}</div><div className="mt-1 text-[8px] text-faint">{candidate.reasons.join(" · ")}</div></div>)}</div></section>
        </div>
        <section className="panel rounded-lg p-4"><h3 className="flex items-center gap-2 text-[11px] font-medium text-ink"><GitCommitHorizontal className="size-3.5 text-amber" /> Blame lineage</h3><div className="mt-2 divide-y divide-line">{ownership.commits.map((commit) => <div key={commit.sha} className="grid gap-1 py-2 text-[9px] md:grid-cols-[110px_160px_minmax(0,1fr)_90px]"><span className="mono text-cyan">{commit.sha.slice(0, 10)}</span><span className="truncate text-muted">{commit.author}</span><span className="truncate text-faint">{commit.summary}</span><span className="mono text-right text-faint">{commit.lines} lines · {commit.filesChanged} files</span></div>)}</div></section>
        <section className="panel rounded-lg p-4"><h3 className="text-[11px] font-medium text-ink">Notification draft</h3><div className="mono mt-2 text-[9px] text-muted">To: {ownership.notification.to.join(", ") || "no owner resolved"}</div><pre className="mono mt-2 max-h-64 overflow-auto whitespace-pre-wrap rounded border border-line bg-[#080b0f] p-3 text-[9px] leading-4 text-muted">{ownership.notification.body}</pre></section>
      </div>
    </div>
  );
}
