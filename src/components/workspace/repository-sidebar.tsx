"use client";

import { useMemo, useState } from "react";
import {
  Braces,
  ChevronRight,
  FileCode2,
  FileJson2,
  FileText,
  Flame,
  FlaskConical,
  FolderCog,
  GitCommitHorizontal,
  Search,
  ShieldCheck
} from "lucide-react";
import type { IncidentAnalysis } from "@/lib/contracts";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { cn, formatNumber, truncateMiddle } from "@/lib/utils";

interface RepositorySidebarProps {
  analysis: IncidentAnalysis;
  selectedFilePath: string;
  onSelectFile: (path: string) => void;
  onOpenReceipt: () => void;
}

export function RepositorySidebar({ analysis, selectedFilePath, onSelectFile, onOpenReceipt }: RepositorySidebarProps) {
  const [query, setQuery] = useState("");
  const [rankByHeat, setRankByHeat] = useState(false);
  const evidencePaths = useMemo(() => new Set(analysis.evidence.map((item) => item.filePath)), [analysis.evidence]);
  const heat = useMemo(() => {
    const scores = new Map<string, number>();
    const bump = (path: string, value: number) => scores.set(path, (scores.get(path) ?? 0) + value);
    for (const item of analysis.evidence) bump(item.filePath, 0.6 + item.relevance);
    for (const node of analysis.causalChain.nodes) if (node.filePath) bump(node.filePath, 0.3);
    bump(analysis.rootCause.filePath, 1.4);
    const max = Math.max(1, ...scores.values());
    return { scores, max };
  }, [analysis]);
  const files = analysis.contextReceipt.filesIncluded
    .filter((file) => file.path.toLowerCase().includes(query.toLowerCase()))
    .sort((left, right) => rankByHeat
      ? (heat.scores.get(right.path) ?? 0) - (heat.scores.get(left.path) ?? 0) || left.path.localeCompare(right.path)
      : 0);

  return (
    <aside className="flex min-h-0 min-w-0 w-full flex-col border-r border-line bg-panel/70">
      <div className="border-b border-line px-3 py-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <GitCommitHorizontal className="size-4 text-amber" />
            <span className="text-[12px] font-medium text-ink">{analysis.repositoryName}</span>
          </div>
          <div className="flex items-center gap-1">
            <button
              onClick={() => setRankByHeat((value) => !value)}
              aria-pressed={rankByHeat}
              title={rankByHeat ? "Return to repository order" : "Rank files by evidence heat"}
              className="rounded p-1 text-faint hover:bg-white/[0.04] hover:text-muted aria-pressed:text-amber"
            >
              <Flame className="size-3.5" />
            </button>
            <Badge variant="outline">{analysis.caseId ?? "local"}</Badge>
          </div>
        </div>
        <div className="mono mt-2 flex items-center justify-between text-[10px] text-faint">
          <span>{analysis.repositoryHash.slice(0, 10)}</span>
          <span>{analysis.contextReceipt.filesIncluded.length} files</span>
        </div>
      </div>

      <div className="border-b border-line p-2">
        <label className="flex h-8 items-center gap-2 rounded border border-line bg-[#090c10] px-2 focus-within:border-line-strong">
          <Search className="size-3.5 text-faint" />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            id="repo-filter" aria-label="Filter repository" placeholder="Filter repository"
            className="min-w-0 flex-1 bg-transparent text-[11px] text-ink placeholder:text-faint focus:outline-none"
          />
          <span className="mono text-[9px] text-faint">⌘K</span>
        </label>
      </div>

      <div className="min-h-0 flex-1 overflow-auto py-1">
        {files.map((file) => {
          const selected = file.path === selectedFilePath;
          const hasEvidence = evidencePaths.has(file.path);
          const Icon = iconFor(file.category);
          return (
            <button
              key={file.path}
              onClick={() => onSelectFile(file.path)}
              className={cn(
                "group flex w-full items-center gap-2 border-l-2 border-transparent px-3 py-1.5 text-left transition-colors hover:bg-white/[0.035]",
                selected && "border-amber bg-amber/[0.055]"
              )}
            >
              <Icon className={cn("size-3.5 shrink-0", selected ? "text-amber" : "text-faint")} />
              <span className={cn("min-w-0 flex-1 truncate text-[11px]", selected ? "text-ink" : "text-muted")} title={file.path}>
                {truncateMiddle(file.path, 34)}
              </span>
              {hasEvidence && <span className="size-1.5 shrink-0 rounded-full bg-cyan" />}
              <span className="h-1 w-7 shrink-0 overflow-hidden rounded bg-white/[0.05]" title={`Evidence heat ${(heat.scores.get(file.path) ?? 0).toFixed(1)}`}>
                <span className="block h-full rounded bg-gradient-to-r from-cyan to-amber" style={{ width: `${((heat.scores.get(file.path) ?? 0) / heat.max) * 100}%` }} />
              </span>
              <span className="mono shrink-0 text-[9px] text-faint">{formatNumber(file.estimatedTokens)}</span>
              <ChevronRight className="size-3 shrink-0 text-transparent group-hover:text-faint" />
            </button>
          );
        })}
      </div>

      <div className="flex items-center justify-between border-t border-line px-3 py-2 text-[9px] text-faint">
        <span>Evidence heat</span>
        <span className="h-1 w-20 rounded bg-gradient-to-r from-cyan/30 via-amber/60 to-amber" />
        <button onClick={() => setRankByHeat((value) => !value)} className="hover:text-muted">{rankByHeat ? "Ranked" : "Rank"}</button>
      </div>

      <button onClick={onOpenReceipt} className="border-t border-line px-3 py-3 text-left transition-colors hover:bg-white/[0.025]">
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-1.5 text-[10px] uppercase tracking-[0.1em] text-faint">
            <ShieldCheck className="size-3 text-green" />
            Context receipt
          </span>
          <span className="mono text-[10px] text-muted">{(analysis.contextReceipt.utilization * 100).toFixed(3)}%</span>
        </div>
        <Progress value={Math.max(0.4, analysis.contextReceipt.utilization * 100)} className="mt-2 h-1" />
        <div className="mt-2 flex items-center justify-between text-[10px] text-faint">
          <span>{formatNumber(analysis.contextReceipt.estimatedTokens)} est. tokens</span>
          <span>{analysis.contextReceipt.redactions} redactions</span>
        </div>
      </button>
    </aside>
  );
}

function iconFor(category: IncidentAnalysis["contextReceipt"]["filesIncluded"][number]["category"]) {
  if (category === "test") return FlaskConical;
  if (category === "config") return FolderCog;
  if (category === "manifest") return FileJson2;
  if (category === "documentation") return FileText;
  if (category === "schema") return Braces;
  return FileCode2;
}
