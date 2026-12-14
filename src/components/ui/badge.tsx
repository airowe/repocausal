import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-[0.08em]",
  {
    variants: {
      variant: {
        default: "border-line bg-white/[0.035] text-muted",
        amber: "border-amber/25 bg-amber/10 text-amber",
        green: "border-green/25 bg-green/10 text-green",
        red: "border-red/25 bg-red/10 text-red",
        cyan: "border-cyan/25 bg-cyan/10 text-cyan",
        outline: "border-line-strong bg-transparent text-muted"
      }
    },
    defaultVariants: { variant: "default" }
  }
);

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement>, VariantProps<typeof badgeVariants> {}

export function Badge({ className, variant, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />;
}
