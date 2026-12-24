"use client";

import { useState } from "react";
import type { OrderView } from "@arthaveda/checkout/contract";
import { Button, Dialog, Notice } from "@/components/admin/ui";
import { orderFetch, type OrderProblem } from "@/lib/checkout-client";
import { STAGES, orderTime, problemText } from "@/lib/checkout-text";
import { OrderFrame, StepTitle } from "./frame";

const ACTIONS = {
  forget: {
    open: "Remove access from this device",
    title: "Remove access from this device?",
    body: "You will not be able to open this order here again. The order itself continues.",
    confirm: "Remove access",
    send: {},
    done: ["Access removed", "This order can't be opened in this browser any more."],
  },
} as const;
type Action = keyof typeof ACTIONS;

export function OrderStatus({
  order,
  orderRef,
  simulated,
}: {
  order: OrderView;
  orderRef: string;
  simulated: boolean;
}) {
  const [asking, setAsking] = useState<Action | null>(null);
  const [done, setDone] = useState<Action | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<OrderProblem | null>(null);

  async function act(action: Action) {
    if (busy) return;
    setBusy(true);
    setProblem(null);
    const answer = await orderFetch(`orders/${orderRef}/${action}`, ACTIONS[action].send);
    setBusy(false);
    // Already closed is what was asked for, also after a lost answer.
    if (answer.ok || answer.code === "order_unavailable") {
      setAsking(null);
      setDone(action);
      return;
    }
    setProblem(answer);
  }

  if (done) {
    const [title, body] = ACTIONS[done].done;
    return (
      <OrderFrame simulated={simulated}>
        <StepTitle key={done} focus>
          {title}
        </StepTitle>
        <p>{body}</p>
      </OrderFrame>
    );
  }

  const [stage, about] = STAGES[order.status];
  const words = problem ? problemText(problem) : null;
  return (
    <OrderFrame simulated={simulated}>
      <StepTitle>Your order</StepTitle>
      <Notice title={stage}>{about}</Notice>
      <dl className="grid gap-x-4 gap-y-3 sm:grid-cols-[12rem_1fr]">
        {(
          [
            ["Order number", order.orderNumber],
            ["Report", order.product],
            ["Language", order.language],
            ["Ordered", `${orderTime(order.placedAt)} (India)`],
          ] as const
        ).map(([name, value]) => (
          <div key={name} className="contents">
            <dt className="text-muted-foreground max-sm:-mb-3">{name}</dt>
            <dd className="font-semibold wrap-anywhere">{value}</dd>
          </div>
        ))}
      </dl>
      <p>This page opens only in this browser, for 30 days. Note your order number.</p>
      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
        <Button onClick={() => location.reload()}>Check status again</Button>
        {(Object.keys(ACTIONS) as Action[]).map((action) => (
          <Button
            key={action}
            onClick={() => {
              setProblem(null);
              setAsking(action);
            }}
          >
            {ACTIONS[action].open}
          </Button>
        ))}
      </div>
      {asking ? (
        <Dialog
          title={ACTIONS[asking].title}
          busy={busy}
          onClose={() => setAsking(null)}
          buttons={
            <>
              <Button
                kind="danger"
                busy={busy}
                busyText="One moment…"
                onClick={() => void act(asking)}
              >
                {ACTIONS[asking].confirm}
              </Button>
              <Button onClick={() => !busy && setAsking(null)}>Keep it</Button>
            </>
          }
        >
          {words ? (
            <Notice type="error" role="alert" title={words[0]}>
              {words[1].replace("Your details are still here. ", "") || null}
            </Notice>
          ) : null}
          <p>{ACTIONS[asking].body}</p>
        </Dialog>
      ) : null}
    </OrderFrame>
  );
}
