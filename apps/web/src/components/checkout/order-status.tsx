"use client";

import { useState } from "react";
import type { OrderView } from "@arthaveda/checkout/contract";
import { AddOrder } from "@/components/account/add-order";
import { Button, Dialog, Notice, buttonClass } from "@/components/admin/ui";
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
  cancel: {
    open: "Cancel and delete my details",
    title: "Cancel this order and delete your details?",
    body: "This cancels the order and deletes your name, number and birth details. It cannot be undone.",
    confirm: "Cancel and delete",
    send: { confirm: true },
    done: [
      "Order cancelled",
      "Your name, number and birth details were deleted. This order can't be opened any more.",
    ],
  },
} as const;
type Action = keyof typeof ACTIONS;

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
    // For removing access, already closed is what was asked for. It does not prove a deletion.
    if (answer.ok || (action === "forget" && answer.code === "order_unavailable")) {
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
  const words =
    problem?.code === "unknown_outcome"
      ? (["We could not confirm this", "Press the button again. Repeating it is safe."] as const)
      : problem
        ? problemText(problem)
        : null;
  const actions: Action[] = order.canCancel ? ["forget", "cancel"] : ["forget"];
  return (
    <OrderFrame simulated={simulated}>
      <StepTitle>Your order</StepTitle>
      <Notice title={stage}>{about}</Notice>
      {order.hasReport ? (
        <a
          href={`/my-order/${orderRef}/report`}
          className={`${buttonClass("main")} min-h-12 sm:self-start`}
        >
          Read your report
        </a>
      ) : null}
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
      {account === "none" ? null : <AddOrder orderRef={orderRef} added={account === "added"} />}
      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
        <Button onClick={() => location.reload()}>Check status again</Button>
        {actions.map((action) => (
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
