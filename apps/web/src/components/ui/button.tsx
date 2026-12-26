"use client";

import type { ButtonHTMLAttributes, Ref } from "react";
import { LoaderCircle } from "lucide-react";
import { clsx } from "clsx";
import { buttonClass } from "./button-class";

export function Button({
  kind,
  busy,
  busyText,
  children,
  className,
  onClick,
  type = "button",
  ref,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  kind?: "main" | "secondary" | "danger" | "link";
  busy?: boolean;
  busyText?: string;
  ref?: Ref<HTMLButtonElement>;
}) {
  return (
    <button
      {...rest}
      ref={ref}
      type={type}
      aria-disabled={busy || rest["aria-disabled"] || undefined}
      className={clsx(buttonClass(kind), className)}
      onClick={(event) => {
        // Stays focusable while running, and a second press does nothing.
        if (busy) return event.preventDefault();
        onClick?.(event);
      }}
    >
      {busy ? <LoaderCircle size={18} aria-hidden className="animate-spin" /> : null}
      {busy && busyText ? busyText : children}
    </button>
  );
}
