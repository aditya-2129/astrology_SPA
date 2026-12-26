import { cn } from "@/lib/utils";

/** In a file of its own, so that pages made on the server can use it too. */
export const buttonClass = (kind: "main" | "secondary" | "danger" | "link" = "secondary") =>
  cn(
    "inline-flex h-button items-center justify-center gap-2 rounded-lg px-4.5 py-2 text-center type-body font-semibold aria-disabled:opacity-70 disabled:cursor-not-allowed disabled:opacity-50",
    kind === "main" &&
      "border border-primary bg-primary text-primary-foreground hover:bg-primary-hover",
    kind === "secondary" && "border border-input bg-background hover:bg-surface",
    kind === "danger" && "border border-danger bg-danger text-background",
    kind === "link" && "px-1 text-primary underline underline-offset-4",
  );
