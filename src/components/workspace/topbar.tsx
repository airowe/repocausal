"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { BarChart3, Command, FolderOpen, Github, Inbox, Menu, Network, Play, Plus, ScanSearch, ServerCog, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Kbd } from "@/components/ui/kbd";

export function Topbar({ onJudge, onLive, onOpenAnalysis, model }: { model: string; onJudge: () => void; onLive: () => void; onOpenAnalysis: () => void }) {
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const mobileNavRef = useRef<HTMLDivElement>(null);
  const mobileToggleRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!mobileNavOpen) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setMobileNavOpen(false);
      mobileToggleRef.current?.focus();
    };
    const closeOutside = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!mobileNavRef.current?.contains(target) && !mobileToggleRef.current?.contains(target)) setMobileNavOpen(false);
    };
    window.addEventListener("keydown", closeOnEscape);
    document.addEventListener("pointerdown", closeOutside);
    return () => {
      window.removeEventListener("keydown", closeOnEscape);
      document.removeEventListener("pointerdown", closeOutside);
    };
  }, [mobileNavOpen]);
  return (
    <header className="flex h-12 shrink-0 items-center justify-between border-b border-line bg-canvas/90 px-3 backdrop-blur">
      <div className="flex items-center gap-4">
        <Link href="/" className="group flex items-center gap-2">
          <span className="relative flex size-6 items-center justify-center rounded border border-amber/30 bg-amber/10 text-amber">
            <ScanSearch className="size-3.5" />
            <span className="absolute -right-0.5 -top-0.5 size-1.5 rounded-full bg-amber pulse-amber" />
          </span>
          <span className="text-[13px] font-semibold tracking-[-0.01em] text-ink">Causehound</span>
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
        <Button variant="ghost" size="sm" aria-label="Open JSON" onClick={onOpenAnalysis}>
          <FolderOpen /> <span className="hidden sm:inline">Open JSON</span>
        </Button>
        <Button variant="ghost" size="sm" aria-label="New analysis" onClick={onLive}>
          <Plus /> <span className="hidden sm:inline">New analysis</span>
        </Button>
        <Button variant="amber" size="sm" aria-label="Judge mode" onClick={onJudge}>
          <Play /> <span className="hidden sm:inline">Judge mode</span>
        </Button>
        <div ref={mobileNavRef} className="relative md:hidden">
          <button ref={mobileToggleRef} type="button" aria-label={mobileNavOpen ? "Close navigation" : "Open navigation"} aria-expanded={mobileNavOpen} aria-controls="mobile-navigation" onClick={() => setMobileNavOpen((open) => !open)} className="flex size-7 items-center justify-center rounded border border-line bg-panel-raised text-muted hover:text-ink">
            {mobileNavOpen ? <X className="size-3.5" /> : <Menu className="size-3.5" />}
          </button>
          {mobileNavOpen && <nav id="mobile-navigation" aria-label="Mobile" className="absolute right-0 top-8 z-50 w-44 rounded-lg border border-line bg-panel-raised p-1 shadow-[0_16px_50px_rgba(0,0,0,0.55)]">
            {[
              ["/", "Investigation", ScanSearch],
              ["/benchmarks", "Benchmarks", BarChart3],
              ["/inbox", "Inbox", Inbox],
              ["/connect", "Connect", Github],
              ["/dependencies", "Dependencies", Network],
              ["/admin", "Admin", ServerCog]
            ].map(([href, label, Icon]) => (
              <Link key={String(href)} href={String(href)} className="flex items-center gap-2 rounded px-2 py-1.5 text-[11px] text-muted hover:bg-white/[0.045] hover:text-ink">
                <Icon className="size-3" /> {String(label)}
              </Link>
            ))}
          </nav>}
        </div>
        <div className="mono ml-1 hidden items-center gap-1 rounded border border-line bg-white/[0.025] px-1.5 py-1 text-[9px] text-faint lg:flex">
          <Command className="size-2.5" /> <Kbd className="border-0 bg-transparent p-0">K</Kbd>
        </div>
      </div>
    </header>
  );
}
