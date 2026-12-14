import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export function Kbd({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <kbd className={cn("mono inline-flex min-w-5 items-center justify-center rounded border border-line bg-white/[0.035] px-1.5 py-0.5 text-[10px] text-faint", className)}>
      {children}
    </kbd>
  );
}
