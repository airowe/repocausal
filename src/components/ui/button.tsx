import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md text-[13px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber/40 disabled:pointer-events-none disabled:opacity-45 [&_svg]:size-4 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default: "bg-ink text-canvas hover:bg-white",
        secondary: "border border-line bg-panel-raised text-ink hover:border-line-strong hover:bg-[#161b24]",
        ghost: "text-muted hover:bg-white/[0.045] hover:text-ink",
        outline: "border border-line bg-transparent text-ink hover:border-line-strong hover:bg-white/[0.03]",
        amber: "border border-amber/30 bg-amber/10 text-amber hover:bg-amber/15",
        destructive: "border border-red/30 bg-red/10 text-red hover:bg-red/15"
      },
      size: {
        default: "h-8 px-3",
        sm: "h-7 rounded px-2 text-xs",
        lg: "h-10 px-4",
        icon: "size-8"
      }
    },
    defaultVariants: { variant: "default", size: "default" }
  }
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : "button";
    return <Comp className={cn(buttonVariants({ variant, size, className }))} ref={ref} {...props} />;
  }
);
Button.displayName = "Button";

export { Button, buttonVariants };
