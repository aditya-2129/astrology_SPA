"use client";

import { useState, type FormEvent } from "react";
import type { TransferRedeemResult } from "@arthaveda/checkout/contract";
import { Frame, StepTitle, useReady } from "@/components/site/frame";
import { useSite } from "@/components/site/texts";
import { Button } from "@/components/ui/button";
import { buttonClass } from "@/components/ui/button-class";
import { Field } from "@/components/ui/field";
import { Notice } from "@/components/ui/notice";
import { orderFetch, type OrderProblem } from "@/lib/checkout-client";
import { orderProblem } from "@/lib/page-text";

/**
 * Second-device redemption form. Accepts the one-use private reference strictly via same-origin
 * POST body — never from URL parameters, analytics or persistent browser storage.
 */
export function OpenOrder() {
  const { t, home } = useSite();
  const ready = useReady();
  const [reference, setReference] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [problem, setProblem] = useState<OrderProblem | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setError(null);
    setProblem(null);
    const trimmed = reference.trim();
    if (!trimmed) {
      setError(t.openOrder.missing);
      return;
    }
    setBusy(true);
    const answer = await orderFetch<TransferRedeemResult>("checkout/transfer/redeem", {
      reference: trimmed,
    });
    // Clear the pasted secret from memory regardless of outcome.
    setReference("");
    if (answer.ok) {
      location.replace(`/my-order/${answer.data.ref}`);
      return;
    }
    setBusy(false);
    setProblem(answer);
  }

  const notice = problem
    ? problem.code === "order_unavailable" || problem.code === "invalid_request"
      ? ([t.openOrder.unavailableTitle, t.openOrder.unavailableBody] as const)
      : orderProblem(t, problem, "none")
    : null;

  return (
    <Frame closed="links">
      <StepTitle>{t.openOrder.title}</StepTitle>
      <p>{t.openOrder.intro}</p>
      {notice ? (
        <Notice type="error" role="alert" title={notice[0]}>
          {notice[1] || null}
        </Notice>
      ) : null}
      <form
        method="post"
        noValidate
        onSubmit={(event) => void submit(event)}
        className="flex flex-col gap-5"
      >
        <Field
          id="transfer-open-reference"
          label={t.openOrder.referenceLabel}
          hint={t.openOrder.referenceHint}
          type="password"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          readOnly={!ready || busy}
          value={reference}
          error={error ?? undefined}
          onChange={(event) => setReference(event.target.value)}
        />
        <p className="text-muted-foreground">{t.openOrder.readOnlyNote}</p>
        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
          <Button type="submit" kind="main" busy={busy} busyText={t.openOrder.opening}>
            {t.openOrder.submit}
          </Button>
          <a href={home} className={buttonClass("secondary")}>
            {t.frame.toHome}
          </a>
        </div>
      </form>
    </Frame>
  );
}
