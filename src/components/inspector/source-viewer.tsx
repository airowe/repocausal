"use client";

import { useEffect, useMemo, useRef } from "react";
import { cn } from "@/lib/utils";

interface SourceViewerProps {
  path: string;
  content: string;
  startLine?: number | null;
  endLine?: number | null;
  className?: string;
}

export function SourceViewer({ path, content, startLine, endLine, className }: SourceViewerProps) {
  const lines = useMemo(() => content.split("\n"), [content]);
  const highlightRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    highlightRef.current?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [path, startLine, endLine]);

  return (
    <div className={cn("flex min-h-0 flex-col overflow-hidden rounded-md border border-line bg-[#080b0f]", className)}>
      <div className="flex h-9 shrink-0 items-center justify-between border-b border-line bg-panel px-3">
        <span className="mono truncate text-[11px] text-muted">{path}</span>
        <span className="mono text-[10px] text-faint">{lines.length} lines</span>
      </div>
      <div className="min-h-0 flex-1 overflow-auto py-2">
        {lines.map((line, index) => {
          const lineNumber = index + 1;
          const highlighted = Boolean(startLine && endLine && lineNumber >= startLine && lineNumber <= endLine);
          return (
            <div
              key={lineNumber}
              ref={highlighted && lineNumber === startLine ? highlightRef : undefined}
              className={cn(
                "grid min-h-5 grid-cols-[52px_minmax(0,1fr)] border-l-2 border-transparent text-[12px] leading-5",
                highlighted && "border-amber bg-amber/[0.08]"
              )}
            >
              <span className={cn("mono select-none pr-3 text-right text-[10px] text-faint", highlighted && "text-amber/80")}>{lineNumber}</span>
              <code className="mono whitespace-pre pr-5 text-[#c7ced9]">{line || " "}</code>
            </div>
          );
        })}
      </div>
    </div>
  );
}
