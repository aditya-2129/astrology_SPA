"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { FlaskConical } from "lucide-react";
import type { CheckoutErrorCode } from "@arthaveda/checkout/contract";
import { problemText } from "@/lib/checkout-text";

export function OrderFrame({
  simulated,
  strip = "Simulated orders. Made-up details only.",
  wide,
  children,
}: {
  simulated: boolean;
  strip?: string;
  wide?: boolean;
  children: ReactNode;
}) {
  // The page can be seen before its code has loaded. A press would be lost until then.
  const [ready, setReady] = useState(false);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => setReady(true), []);
  return (
    <>
      {simulated ? (
        <p className="flex items-center justify-center gap-2 bg-info-soft px-4 py-1.5 text-sm font-semibold text-info print:hidden">
          <FlaskConical size={14} aria-hidden className="shrink-0" />
          {strip}
        </p>
      ) : null}
      <header className="border-b border-border py-3 print:hidden">
        <p className="mx-auto max-w-5xl px-4 text-lg font-semibold text-primary">ArthaVeda</p>
      </header>
      <main
        className={`mx-auto flex w-full flex-col gap-5 px-4 py-6 print:max-w-none print:p-0 ${wide ? "max-w-5xl" : "max-w-2xl"}`}
      >
        <fieldset role="presentation" disabled={!ready} className="contents">
          {children}
        </fieldset>
      </main>
    </>
  );
}

/** Focus moves here when another step opens, not on the first load. */
export function StepTitle({ children, focus }: { children: string; focus?: boolean }) {
  const ref = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (focus) ref.current?.focus();
  }, [focus]);
  useEffect(() => {
    document.title = `${children} | ArthaVeda`;
  }, [children]);
  return (
    <h1 ref={ref} tabIndex={-1} className="text-2xl font-semibold md:text-[28px]">
      {children}
    </h1>
  );
}

export function Stopped({ code, simulated }: { code: CheckoutErrorCode; simulated: boolean }) {
  const [title, body] = problemText({ code });
  return (
    <OrderFrame simulated={simulated}>
      <StepTitle>{title}</StepTitle>
      {body ? <p>{body.replace("Your details are still here. ", "")}</p> : null}
    </OrderFrame>
  );
}
