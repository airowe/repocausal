"use client";

import Link from "next/link";
import { BarChart3, Command, Github, Inbox, Network, Play, Plus, ScanSearch, ServerCog } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Kbd } from "@/components/ui/kbd";

export function Topbar({ onJudge, onLive, model }: { model: string; onJudge: () => void; onLive: () => void }) {
  return (
    <header className="flex h-12 shrink-0 items-center justify-between border-b border-line bg-canvas/90 px-3 backdrop-blur">
      <div className="flex items-center gap-4">
        <Link href="/" className="group flex items-center gap-2">
          <span className="relative flex size-6 items-center justify-center rounded border border-amber/30 bg-amber/10 text-amber">
            <ScanSearch className="size-3.5" />
            <span className="absolute -right-0.5 -top-0.5 size-1.5 rounded-full bg-amber pulse-amber" />
          </span>
          <span className="text-[13px] font-semibold tracking-[-0.01em] text-ink">RepoCausal</span>
        </Link>
        <nav aria-label="Primary" className="hidden items-center gap-1 md:flex">
          <Link href="/" aria-current="page" className="rounded bg-white/[0.045] px-2 py-1 text-[11px] text-ink">Investigation</Link>
          <Link href="/benchmarks" className="flex items-center gap-1.5 rounded px-2 py-1 text-[11px] text-faint transition-colors hover:bg-white/[0.035] hover:text-muted">
            <BarChart3 className="size-3" /> Benchmarks
          </Link>
          <Link href="/inbox" className="flex items-center gap-1.5 rounded px-2 py-1 text-[11px] text-faint transition-colors hover:bg-white/[0.035] hover:text-muted">
            <Inbox className="size-3" /> Inbox
          </Link>
          <Link href="/connect" className="flex items-center gap-1.5 rounded px-2 py-1 text-[11px] text-faint transition-colors hover:bg-white/[0.035] hover:text-muted">
            <Github className="size-3" /> Connect
          </Link>
          <Link href="/dependencies" className="flex items-center gap-1.5 rounded px-2 py-1 text-[11px] text-faint transition-colors hover:bg-white/[0.035] hover:text-muted">
            <Network className="size-3" /> Dependencies
          </Link>
          <Link href="/admin" className="flex items-center gap-1.5 rounded px-2 py-1 text-[11px] text-faint transition-colors hover:bg-white/[0.035] hover:text-muted">
            <ServerCog className="size-3" /> Admin
          </Link>
        </nav>
      </div>

      <div className="flex items-center gap-2">
        <Badge variant="outline" className="hidden sm:inline-flex">{model}</Badge>
        <Button variant="ghost" size="sm" aria-label="New analysis" onClick={onLive}>
          <Plus /> <span className="hidden sm:inline">New analysis</span>
        </Button>
        <Button variant="amber" size="sm" onClick={onJudge}>
          <Play /> Judge mode
        </Button>
        <div className="mono ml-1 hidden items-center gap-1 rounded border border-line bg-white/[0.025] px-1.5 py-1 text-[9px] text-faint lg:flex">
          <Command className="size-2.5" /> <Kbd className="border-0 bg-transparent p-0">K</Kbd>
        </div>
      </div>
    </header>
  );
}
