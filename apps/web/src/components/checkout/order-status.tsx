"use client";

import { useState } from "react";
import type { OrderStage, OrderView } from "@arthaveda/checkout/contract";
import { AddOrder } from "@/components/account/add-order";
import { Frame, StepTitle } from "@/components/site/frame";
import { useSite } from "@/components/site/texts";
import { Button } from "@/components/ui/button";
import { buttonClass } from "@/components/ui/button-class";
import { Facts, Progress, type ProgressStep } from "@/components/ui/content";
import { Dialog } from "@/components/ui/dialog";
import { Notice } from "@/components/ui/notice";
import { orderFetch, type OrderProblem } from "@/lib/checkout-client";
import { fill } from "@/lib/fill";
import { dateTime, orderProblem } from "@/lib/page-text";
import type { Texts } from "@/text/en";

/** What is sent. The words stand under the same names. */
const ACTIONS = { forget: {}, cancel: { confirm: true } } as const;
type Action = keyof typeof ACTIONS;

/** The way of an order. Whether it is being checked is said only while it is. */
const WAY: readonly OrderStage[] = ["received", "preparing", "checking", "almost_done", "finished"];
function wayOf(t: Texts, stage: OrderStage): readonly ProgressStep[] | null {
  const at = WAY.indexOf(stage);
  if (at < 0) return null;
  return WAY.filter((step) => step !== "checking" || stage === "checking").map((step) => {
    const [title, text] = t.stages[step];
    if (step === stage) return { title, text, state: step === "finished" ? "done" : "now" };
    return { title, state: WAY.indexOf(step) < at ? "done" : "next" };
  });
}

export function OrderStatus({
  order,
  orderRef,
  simulated,
  account,
}: {
  order: OrderView;
  orderRef: string;
  simulated: boolean;
  account: "none" | "can_add" | "added";
}) {
  const { t } = useSite();
  const strip = simulated ? "orders" : null;
  const [asking, setAsking] = useState<Action | null>(null);
  const [done, setDone] = useState<Action | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<OrderProblem | null>(null);

  async function act(action: Action) {
    if (busy) return;
    setBusy(true);
    setProblem(null);
    const answer = await orderFetch(`orders/${orderRef}/${action}`, ACTIONS[action]);
    setBusy(false);
    // For removing access, already closed is what was asked for. It does not prove a deletion.
    if (answer.ok || (action === "forget" && answer.code === "order_unavailable")) {
      setAsking(null);
      setDone(action);
      return;
    }
    setProblem(answer);
  }

  if (done) {
    const { doneTitle, doneBody } = t[done];
    return (
      <Frame strip={strip}>
        <StepTitle key={done} focus>
          {doneTitle}
        </StepTitle>
        <p>{doneBody}</p>
      </Frame>
    );
  }

  const [stage, about] = t.stages[order.status];
  const way = wayOf(t, order.status);
  const words =
    problem?.code === "unknown_outcome"
      ? ([t.orderProblems.unknown_outcome[0], t.status.safeRepeat] as const)
      : problem
        ? orderProblem(t, problem, "none")
        : null;
  const actions: Action[] = order.canCancel ? ["forget", "cancel"] : ["forget"];
  return (
    <Frame strip={strip}>
      <StepTitle>{t.status.title}</StepTitle>
      {way ? (
        <Progress label={t.status.progress} steps={way} words={t.status} />
      ) : (
        <Notice type="warning" title={stage}>
          {about}
        </Notice>
      )}
      {order.hasReport ? (
        <a href={`/my-order/${orderRef}/report`} className={`${buttonClass("main")} sm:self-start`}>
          {t.status.read}
        </a>
      ) : null}
      <Facts
        rows={[
          [t.status.number, order.orderNumber],
          [t.status.report, order.product],
          [t.status.language, order.language],
          [t.status.ordered, fill(t.frame.india, { time: dateTime(t, order.placedAt) })],
        ]}
      />
      <p>{t.status.where}</p>
      {account === "none" ? null : <AddOrder orderRef={orderRef} added={account === "added"} />}
      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
        <Button onClick={() => location.reload()}>{t.status.again}</Button>
        {actions.map((action) => (
          <Button
            key={action}
            onClick={() => {
              setProblem(null);
              setAsking(action);
            }}
          >
            {t[action].open}
          </Button>
        ))}
      </div>
      {asking ? (
        <Dialog
          title={t[asking].title}
          busy={busy}
          onClose={() => setAsking(null)}
          buttons={
            <>
              <Button
                kind="danger"
                busy={busy}
                busyText={t.frame.moment}
                onClick={() => void act(asking)}
              >
                {t[asking].confirm}
              </Button>
              <Button onClick={() => !busy && setAsking(null)}>{t.status.keepIt}</Button>
            </>
          }
        >
          {words ? (
            <Notice type="error" role="alert" title={words[0]}>
              {words[1] || null}
            </Notice>
          ) : null}
          <p>{t[asking].body}</p>
        </Dialog>
      ) : null}
    </Frame>
  );
}
