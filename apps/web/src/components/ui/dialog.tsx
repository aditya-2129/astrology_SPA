"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";
import { cn } from "@/lib/utils";

/** Phone: a sheet at the bottom. From 640 px: centred. */
export function Dialog({
  title,
  busy,
  onClose,
  children,
  buttons,
  side,
}: {
  title: string;
  busy?: boolean;
  onClose: () => void;
  children: ReactNode;
  buttons?: ReactNode;
  side?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const id = useId();
  useEffect(() => {
    const dialog = ref.current!;
    const opener = document.activeElement as HTMLElement | null;
    if (!dialog.open) dialog.showModal();
    const first = dialog.querySelector<HTMLElement>("[data-first]");
    (first ?? heading.current)?.focus();
    return () => {
      dialog.close();
      const back = opener?.isConnected ? opener : document.querySelector<HTMLElement>("h1");
      back?.focus();
    };
  }, []);
  return (
    <dialog
      ref={ref}
      aria-labelledby={id}
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onClose();
      }}
      className={cn(
        "sheet animate-in fade-in bg-background text-foreground duration-150",
        side
          ? "mr-0 ml-auto h-dvh max-h-dvh w-80 max-w-full p-4"
          : "mt-auto mb-0 max-h-[90dvh] w-full max-w-full rounded-t-2xl p-4 slide-in-from-bottom-2 sm:m-auto sm:w-120 sm:rounded-xl sm:p-6",
      )}
    >
      <form
        method="post"
        noValidate
        onSubmit={(event) => event.preventDefault()}
        className="flex flex-col gap-4"
      >
        <h2 id={id} ref={heading} tabIndex={-1} className="text-lg font-semibold wrap-anywhere">
          {title}
        </h2>
        {children}
        {buttons ? (
          <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">{buttons}</div>
        ) : null}
      </form>
    </dialog>
  );
}
