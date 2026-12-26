"use client";

import { useState } from "react";
import { useSite } from "@/components/site/texts";
import { Button } from "@/components/ui/button";
import { buttonClass } from "@/components/ui/button-class";
import { accountFetch, type AccountProblem } from "@/lib/account-client";
import { Problem } from "./parts";

/** Shown on an order page to someone who is signed in. */
export function AddOrder({ orderRef, added: before }: { orderRef: string; added: boolean }) {
  const { t } = useSite();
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
    <section aria-label={t.addOrder.region} className="flex flex-col items-start gap-3">
      <Problem problem={problem} />
      <p role="status" className={added ? "font-semibold" : "sr-only"}>
        {added ? t.addOrder.added : ""}
      </p>
      {added ? (
        <a className={buttonClass("secondary")} href="/account">
          {t.addOrder.open}
        </a>
      ) : (
        <Button busy={busy} busyText={t.frame.moment} onClick={() => void add()}>
          {t.addOrder.add}
        </Button>
      )}
    </section>
  );
}
