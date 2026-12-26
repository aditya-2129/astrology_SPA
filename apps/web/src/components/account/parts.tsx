"use client";

import { useState, type ReactNode, type Ref } from "react";
import { Copy } from "lucide-react";
import { Frame, StepTitle } from "@/components/site/frame";
import { useSite } from "@/components/site/texts";
import { Button } from "@/components/ui/button";
import { buttonClass } from "@/components/ui/button-class";
import { Notice } from "@/components/ui/notice";
import type { AccountProblem } from "@/lib/account-client";
import { accountProblem } from "@/lib/page-text";

export function AccountFrame({
  simulated,
  closed,
  children,
}: {
  simulated: boolean;
  /** Shows a recovery code, which exists only on this screen. */
  closed?: boolean;
  children: ReactNode;
}) {
  return (
    <Frame strip={simulated ? "signIn" : null} closed={closed ? "all" : undefined}>
      {children}
    </Frame>
  );
}

export function Problem({
  problem,
  ref,
}: {
  problem: AccountProblem | null;
  ref?: Ref<HTMLDivElement>;
}) {
  const { t } = useSite();
  if (!problem) return null;
  const [title, body] = accountProblem(t, problem);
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
  const { t } = useSite();
  const [title, body] = accountProblem(t, problem);
  return (
    <AccountFrame simulated={simulated}>
      <StepTitle>{title}</StepTitle>
      {body ? <p>{body}</p> : null}
      {problem.code === "signed_out" ? (
        <a className={`${buttonClass("main")} self-start`} href="/sign-in">
          {t.signIn.link}
        </a>
      ) : null}
    </AccountFrame>
  );
}

/** Says so when the browser does not allow copying. The text stays selectable either way. */
export function CopyButton({ text, children }: { text: string; children: string }) {
  const { t } = useSite();
  const [said, setSaid] = useState<"" | "copied" | "copyRefused">("");
  return (
    <div className="flex flex-wrap items-center gap-x-3">
      <Button
        onClick={() => {
          setSaid("");
          navigator.clipboard.writeText(text).then(
            () => setSaid("copied"),
            () => setSaid("copyRefused"),
          );
        }}
      >
        <Copy size={18} aria-hidden />
        {children}
      </Button>
      <span role="status">{said && t.signIn[said]}</span>
    </div>
  );
}

export function RecoveryCode({ code, children }: { code: string; children: ReactNode }) {
  const { t } = useSite();
  return (
    <>
      <p
        data-testid="recovery-code"
        className="border border-border bg-surface p-4 text-center type-sub font-semibold tabular-nums wrap-anywhere select-all"
      >
        {code}
      </p>
      <p>{t.signIn.codeWhy}</p>
      <CopyButton text={code}>{t.signIn.copyCode}</CopyButton>
      {children}
    </>
  );
}
