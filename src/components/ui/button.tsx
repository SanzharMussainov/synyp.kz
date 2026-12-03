import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "motion-press inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-full text-sm font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-4",
  {
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground hover:bg-primary-hover",
        dark: "bg-ink text-white hover:bg-ink/85",
        outline: "bg-muted text-foreground hover:bg-border",
        light: "bg-card text-peach-ink hover:bg-warm",
      },
      size: { default: "h-11 px-5 py-2", lg: "h-13 px-7 text-base" },
    },
    defaultVariants: { variant: "default", size: "default" },
  },
);

// Подпись из одного текста «перекатывается» при наведении (.motion-roll в globals.css).
// Кнопки со значками не трогаются: у значка нет копии-тени.
const label = (text: string) => (
  <span className="motion-roll-label">{text}</span>
);

function Button({
  className,
  variant,
  size,
  asChild = false,
  children,
  ...props
}: React.ComponentProps<"button"> &
  VariantProps<typeof buttonVariants> & { asChild?: boolean }) {
  const Comp = asChild ? Slot : "button";
  let content = children;
  if (!asChild && typeof children === "string") content = label(children);
  else if (
    asChild &&
    React.isValidElement<{ children?: React.ReactNode }>(children) &&
    typeof children.props.children === "string"
  )
    content = React.cloneElement(
      children,
      undefined,
      label(children.props.children),
    );
  return (
    <Comp
      data-slot="button"
      className={cn(
        buttonVariants({ variant, size, className }),
        content !== children && "motion-roll",
      )}
      {...props}
    >
      {content}
    </Comp>
  );
}

export { Button, buttonVariants };
