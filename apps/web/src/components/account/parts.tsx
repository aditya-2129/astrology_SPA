"use client";

import { useState, type ReactNode, type Ref } from "react";
import { Copy } from "lucide-react";
import { Button, Notice, buttonClass } from "@/components/admin/ui";
import { OrderFrame, StepTitle } from "@/components/checkout/frame";
import type { AccountProblem } from "@/lib/account-client";
import { accountProblem } from "@/lib/account-text";

export function AccountFrame({ simulated, children }: { simulated: boolean; children: ReactNode }) {
  return (
    <OrderFrame simulated={simulated} strip="Simulated sign-in. Made-up numbers only.">
      {children}
    </OrderFrame>
  );
}

export function Problem({
  problem,
  ref,
}: {
  problem: AccountProblem | null;
  ref?: Ref<HTMLDivElement>;
}) {
  if (!problem) return null;
  const [title, body] = accountProblem(problem);
  return (
    <Notice ref={ref} type="error" role="alert" title={title}>
      {body || null}
    </Notice>
  );
}

export function AccountStopped({
  problem,
  simulated,
}: {
  problem: AccountProblem;
  simulated: boolean;
}) {
  const [title, body] = accountProblem(problem);
  return (
    <AccountFrame simulated={simulated}>
      <StepTitle>{title}</StepTitle>
      {body ? <p>{body}</p> : null}
      {problem.code === "signed_out" ? (
        <a className={`${buttonClass("main")} self-start`} href="/sign-in">
          Sign in
        </a>
      ) : null}
    </AccountFrame>
  );
}

/** Says so when the browser does not allow copying. The text stays selectable either way. */
export function CopyButton({ text, children }: { text: string; children: string }) {
  const [said, setSaid] = useState("");
  return (
    <div className="flex flex-wrap items-center gap-x-3">
      <Button
        onClick={() => {
          setSaid("");
          navigator.clipboard.writeText(text).then(
            () => setSaid("Copied"),
            () => setSaid("Copying is not allowed here. Select the text instead."),
          );
        }}
      >
        <Copy size={18} aria-hidden />
        {children}
      </Button>
      <span role="status">{said}</span>
    </div>
  );
}

export function RecoveryCode({ code, children }: { code: string; children: ReactNode }) {
  return (
    <>
      <p
        data-testid="recovery-code"
        className="rounded-lg border border-border bg-surface p-4 text-center text-lg font-semibold tabular-nums wrap-anywhere select-all"
      >
        {code}
      </p>
      <p>
        You need it to open this account in another browser. We can&apos;t show it again or send it
        to you. Keep it private: we never ask for it by phone or message.
      </p>
      <CopyButton text={code}>Copy the code</CopyButton>
      {children}
    </>
  );
}
