"use client";

import { useState } from "react";
import { Button, buttonClass } from "@/components/admin/ui";
import { accountFetch, type AccountProblem } from "@/lib/account-client";
import { Problem } from "./parts";

/** Shown on an order page to someone who is signed in. */
export function AddOrder({ orderRef, added: before }: { orderRef: string; added: boolean }) {
  const [added, setAdded] = useState(before);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<AccountProblem | null>(null);
  async function add() {
    if (busy) return;
    setBusy(true);
    setProblem(null);
    const answer = await accountFetch(`account/orders/${orderRef}/link`, {});
    setBusy(false);
    if (answer.ok) setAdded(true);
    else setProblem(answer);
  }
  return (
    <section aria-label="Account" className="flex flex-col items-start gap-3">
      <Problem problem={problem} />
      <p role="status" className={added ? "font-semibold" : "sr-only"}>
        {added ? "This order is in your account." : ""}
      </p>
      {added ? (
        <a className={buttonClass("secondary")} href="/account">
          Open my account
        </a>
      ) : (
        <Button busy={busy} busyText="One moment…" onClick={() => void add()}>
          Add to my account
        </Button>
      )}
    </section>
  );
}
