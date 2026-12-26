"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type {
  CheckoutResponse,
  OrderProgress,
  OrderViewWithProgress,
  ProgressDetail,
  TransferIssueResult,
} from "@arthaveda/checkout/contract";
import { AddOrder } from "@/components/account/add-order";
import { Frame, StepTitle } from "@/components/site/frame";
import { useSite } from "@/components/site/texts";
import { Button } from "@/components/ui/button";
import { buttonClass } from "@/components/ui/button-class";
import { Facts, Progress, type ProgressStep } from "@/components/ui/content";
import { Dialog } from "@/components/ui/dialog";
import { inputClass } from "@/components/ui/field";
import { Notice, ShortMessage } from "@/components/ui/notice";
import { orderFetch, type OrderAnswer, type OrderProblem } from "@/lib/checkout-client";
import { fill } from "@/lib/fill";
import { dateTime, orderProblem, waitText } from "@/lib/page-text";
import type { Texts } from "@/text/en";

/** Actions that post directly to an order endpoint. */
const ACTIONS = {
  forget: {},
  cancel: { confirm: true },
  clear: {},
} as const;
type CloseAction = keyof typeof ACTIONS;

/** Automatic refresh schedule in seconds while the tab is visible. */
const REFRESH_SECONDS = [5, 10, 20, 40] as const;
const MAX_BACKOFF_SECONDS = 300;
const STATUS_TIMEOUT_MS = 20_000;

/** The customer-facing steps for active/completed orders. */
const WAY: readonly ProgressDetail[] = [
  "queued",
  "processing",
  "review_hold",
  "rendering",
  "completed",
];

function wayOf(t: Texts, detail: ProgressDetail): readonly ProgressStep[] | null {
  const effective: ProgressDetail = detail === "retry_scheduled" ? "processing" : detail;
  const at = WAY.indexOf(effective);
  if (at < 0) return null;
  return WAY.filter((step) => step !== "review_hold" || effective === "review_hold").map((step) => {
    const [title, text] = t.progressStages[step];
    if (step === effective) {
      return {
        title: detail === "retry_scheduled" ? t.progressStages.retry_scheduled[0] : title,
        text: detail === "retry_scheduled" ? t.progressStages.retry_scheduled[1] : text,
        state: step === "completed" ? "done" : "now",
      };
    }
    return { title, state: WAY.indexOf(step) < at ? "done" : "next" };
  });
}

async function fetchStatus(orderRef: string): Promise<OrderAnswer<OrderViewWithProgress>> {
  if (!navigator.onLine) return { ok: false, code: "offline" };
  try {
    const response = await fetch(`/api/orders/${orderRef}`, {
      method: "GET",
      cache: "no-store",
      credentials: "same-origin",
      signal: AbortSignal.timeout(STATUS_TIMEOUT_MS),
    });
    const answer = (await response.json()) as CheckoutResponse<OrderViewWithProgress>;
    if (answer.ok) return { ok: true, data: answer.data };
    const wait = Number(response.headers.get("retry-after"));
    return {
      ok: false,
      code: answer.code,
      fields: answer.fields,
      retryAfter: wait > 0 ? wait : undefined,
    };
  } catch {
    return { ok: false, code: "unavailable" };
  }
}

function nextDelaySeconds(attempt: number, progress: OrderProgress, serverBackoff: number | null) {
  const base = REFRESH_SECONDS[attempt] ?? REFRESH_SECONDS[REFRESH_SECONDS.length - 1]!;
  const hint = Math.max(progress.retryAfterSeconds ?? 0, serverBackoff ?? 0);
  if (hint > base) return Math.min(MAX_BACKOFF_SECONDS, hint);
  return base;
}

const dialogKeyOf = (action: CloseAction) => (action === "clear" ? "clearDevice" : action);

export function OrderStatus({
  order,
  orderRef,
  simulated,
  account,
}: {
  order: OrderViewWithProgress;
  orderRef: string;
  simulated: boolean;
  account: "none" | "can_add" | "added";
}) {
  const { t, home } = useSite();
  const strip = simulated ? "orders" : null;
  const [current, setCurrent] = useState<OrderViewWithProgress>(order);
  const [unavailable, setUnavailable] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshProblem, setRefreshProblem] = useState<OrderProblem | null>(null);
  const [autoAttempt, setAutoAttempt] = useState(0);
  const [serverBackoff, setServerBackoff] = useState<number | null>(null);
  const [asking, setAsking] = useState<CloseAction | null>(null);
  const [done, setDone] = useState<CloseAction | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<OrderProblem | null>(null);

  // One-use second-device transfer dialog state (in-memory only, never persisted).
  const [transferOpen, setTransferOpen] = useState(false);
  const [transferBusy, setTransferBusy] = useState(false);
  const [transferError, setTransferError] = useState<OrderProblem | null>(null);
  const [issued, setIssued] = useState<TransferIssueResult | null>(null);
  const [copyMessage, setCopyMessage] = useState("");
  const referenceInput = useRef<HTMLInputElement>(null);

  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const progress = current.progress;
  const isOwner = progress.access === "owner";
  const canAutoRefresh =
    !done &&
    !unavailable &&
    progress.canRefreshAutomatically &&
    autoAttempt < REFRESH_SECONDS.length;

  const refresh = useCallback(
    async (fromAuto: boolean) => {
      if (refreshing || busy || done || unavailable) return;
      setRefreshing(true);
      const answer = await fetchStatus(orderRef);
      if (!mounted.current) return;
      setRefreshing(false);
      if (answer.ok) {
        if (!answer.data.progress.allowedActions.includes("transfer")) {
          setIssued(null);
          setTransferOpen(false);
        }
        setCurrent(answer.data);
        setRefreshProblem(null);
        setServerBackoff(null);
        setAutoAttempt((n) => (fromAuto ? n + 1 : 0));
        return;
      }
      if (answer.code === "order_unavailable") {
        setUnavailable(true);
        setIssued(null);
        setTransferOpen(false);
        return;
      }
      if (answer.code === "busy" && answer.retryAfter) {
        setServerBackoff(answer.retryAfter);
      }
      setRefreshProblem(answer);
      if (fromAuto) setAutoAttempt((n) => n + 1);
    },
    [busy, done, orderRef, refreshing, unavailable],
  );

  useEffect(() => {
    if (!canAutoRefresh) return;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const schedule = () => {
      if (timer !== null) clearTimeout(timer);
      if (document.visibilityState !== "visible") return;
      const delaySeconds = nextDelaySeconds(autoAttempt, progress, serverBackoff);
      timer = setTimeout(() => {
        if (document.visibilityState !== "visible") return;
        void refresh(true);
      }, delaySeconds * 1000);
    };

    const onVisibility = () => {
      if (document.visibilityState === "visible") schedule();
      else if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
    };

    schedule();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      if (timer !== null) clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [autoAttempt, canAutoRefresh, progress, refresh, serverBackoff]);

  async function act(action: CloseAction) {
    if (busy) return;
    setBusy(true);
    setProblem(null);
    const answer = await orderFetch(`orders/${orderRef}/${action}`, ACTIONS[action]);
    if (!mounted.current) return;
    setBusy(false);
    // For removing/clearing access, already closed is what was asked for. It does not prove a deletion.
    if (
      answer.ok ||
      ((action === "forget" || action === "clear") && answer.code === "order_unavailable")
    ) {
      setAsking(null);
      setIssued(null);
      setTransferOpen(false);
      setDone(action);
      return;
    }
    setProblem(answer);
  }

  async function issueReference() {
    if (transferBusy || issued) return;
    setTransferBusy(true);
    setTransferError(null);
    setCopyMessage("");
    const answer = await orderFetch<TransferIssueResult>(`orders/${orderRef}/transfer`, {
      confirm: true,
    });
    if (!mounted.current) return;
    setTransferBusy(false);
    if (answer.ok) {
      setIssued(answer.data);
      return;
    }
    if (answer.code === "order_unavailable") {
      setTransferOpen(false);
      setUnavailable(true);
      return;
    }
    setTransferError(answer);
  }

  async function copyReference() {
    if (!issued) return;
    try {
      await navigator.clipboard.writeText(issued.reference);
      setCopyMessage(t.transfer.copied);
    } catch {
      referenceInput.current?.select();
      setCopyMessage(t.transfer.copyRefused);
    }
  }

  function closeTransfer() {
    if (transferBusy) return;
    // Clear the one-use secret immediately from memory.
    setIssued(null);
    setTransferError(null);
    setCopyMessage("");
    setTransferOpen(false);
  }

  if (done) {
    const key = dialogKeyOf(done);
    const { doneTitle, doneBody } = t[key];
    return (
      <Frame strip={strip}>
        <StepTitle key={done} focus>
          {doneTitle}
        </StepTitle>
        <p>{doneBody}</p>
        <a href={home} className={`${buttonClass("secondary")} self-start`}>
          {t.frame.toHome}
        </a>
      </Frame>
    );
  }

  if (unavailable) {
    const [title, text] = t.orderProblems.order_unavailable;
    return (
      <Frame strip={strip}>
        <StepTitle key="unavailable" focus>
          {title}
        </StepTitle>
        <p>{text}</p>
        <a href={home} className={`${buttonClass("secondary")} self-start`}>
          {t.frame.toHome}
        </a>
      </Frame>
    );
  }

  const [stageTitle, stageAbout] = t.progressStages[progress.stage];
  const way = wayOf(t, progress.stage);
  const words =
    problem?.code === "unknown_outcome"
      ? ([t.orderProblems.unknown_outcome[0], t.status.safeRepeat] as const)
      : problem
        ? orderProblem(t, problem, "none")
        : null;
  const refreshWords = refreshProblem
    ? refreshProblem.code === "busy"
      ? orderProblem(t, refreshProblem, "none")
      : ([t.status.refreshFailedTitle, t.status.refreshFailedBody] as const)
    : null;
  const transferProblemWords = transferError ? orderProblem(t, transferError, "none") : null;

  const canCancel = progress.allowedActions.includes("cancel");
  const canForget = progress.allowedActions.includes("forget");
  const canTransfer = progress.allowedActions.includes("transfer");
  const canClear = progress.allowedActions.includes("clear_device");
  const canReadReport = progress.allowedActions.includes("read_report");
  const autoPaused =
    progress.canRefreshAutomatically && autoAttempt >= REFRESH_SECONDS.length && !refreshing;

  return (
    <Frame strip={strip}>
      <StepTitle>{t.status.title}</StepTitle>
      {!isOwner ? (
        <Notice type="info" title={t.status.readOnlyTitle}>
          <p>{t.status.readOnlyBody}</p>
          <p className="mt-1 text-muted-foreground">
            {fill(t.status.readOnlyExpires, { time: dateTime(t, progress.expiresAt) })}
          </p>
        </Notice>
      ) : null}
      {refreshWords ? (
        <Notice type="warning" role="alert" title={refreshWords[0]}>
          {refreshWords[1]}
        </Notice>
      ) : null}
      {way ? (
        <Progress label={t.status.progress} steps={way} words={t.status} />
      ) : (
        <Notice type={progress.stage === "failed" ? "error" : "warning"} title={stageTitle}>
          {stageAbout}
        </Notice>
      )}
      {progress.stage === "retry_scheduled" && progress.retryAfterSeconds !== null ? (
        <p className="text-muted-foreground">
          {fill(t.status.retryAfter, { wait: waitText(t, progress.retryAfterSeconds) })}
        </p>
      ) : null}
      {progress.stage === "queued" && isOwner ? (
        <p className="text-muted-foreground">{t.status.cancelWindow}</p>
      ) : null}
      {autoPaused ? (
        <p role="status" className="text-muted-foreground">
          {t.status.autoPaused}
        </p>
      ) : null}
      {progress.stage === "completed" && canReadReport && !progress.pdfAvailable ? (
        <Notice type="warning" title={t.status.pdfUnavailableTitle}>
          {t.status.pdfUnavailableBody}
        </Notice>
      ) : null}
      {canReadReport ? (
        <a href={`/my-order/${orderRef}/report`} className={`${buttonClass("main")} sm:self-start`}>
          {t.status.read}
        </a>
      ) : null}
      <Facts
        rows={[
          [t.status.number, current.orderNumber],
          [t.status.report, current.product],
          [t.status.language, current.language],
          [t.status.ordered, fill(t.frame.india, { time: dateTime(t, current.placedAt) })],
        ]}
      />
      {isOwner ? <p>{t.status.where}</p> : null}
      {isOwner && account !== "none" ? (
        <AddOrder orderRef={orderRef} added={account === "added"} />
      ) : null}
      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
        <Button
          busy={refreshing}
          busyText={t.status.checkingStatus}
          onClick={() => void refresh(false)}
        >
          {t.status.again}
        </Button>
        {canTransfer ? (
          <Button
            onClick={() => {
              setTransferError(null);
              setIssued(null);
              setCopyMessage("");
              setTransferOpen(true);
            }}
          >
            {t.transfer.open}
          </Button>
        ) : null}
        {canForget ? (
          <Button
            onClick={() => {
              setProblem(null);
              setAsking("forget");
            }}
          >
            {t.forget.open}
          </Button>
        ) : null}
        {canCancel ? (
          <Button
            onClick={() => {
              setProblem(null);
              setAsking("cancel");
            }}
          >
            {t.cancel.open}
          </Button>
        ) : null}
        {canClear ? (
          <Button
            onClick={() => {
              setProblem(null);
              setAsking("clear");
            }}
          >
            {t.clearDevice.open}
          </Button>
        ) : null}
        {progress.stage === "failed" ||
        progress.stage === "cancelled" ||
        progress.stage === "expired" ? (
          <a href={home} className={buttonClass("secondary")}>
            {t.frame.toHome}
          </a>
        ) : null}
      </div>
      {asking ? (
        <Dialog
          title={t[dialogKeyOf(asking)].title}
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
                {t[dialogKeyOf(asking)].confirm}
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
          <p>{t[dialogKeyOf(asking)].body}</p>
        </Dialog>
      ) : null}
      {transferOpen ? (
        <Dialog
          title={issued ? t.transfer.readyTitle : t.transfer.title}
          busy={transferBusy}
          onClose={closeTransfer}
          buttons={
            issued ? (
              <>
                <Button kind="main" onClick={() => void copyReference()}>
                  {t.transfer.copy}
                </Button>
                <Button onClick={closeTransfer}>{t.transfer.close}</Button>
              </>
            ) : (
              <>
                <Button
                  kind="main"
                  busy={transferBusy}
                  busyText={t.transfer.creating}
                  onClick={() => void issueReference()}
                >
                  {t.transfer.confirm}
                </Button>
                <Button onClick={closeTransfer}>{t.status.keepIt}</Button>
              </>
            )
          }
        >
          {transferProblemWords ? (
            <Notice type="error" role="alert" title={transferProblemWords[0]}>
              {transferProblemWords[1] || null}
            </Notice>
          ) : null}
          {issued ? (
            <>
              <p>{t.transfer.readyBody}</p>
              <div className="flex flex-col gap-1">
                <label htmlFor="transfer-reference" className="font-semibold">
                  {t.transfer.referenceLabel}
                </label>
                <input
                  id="transfer-reference"
                  ref={referenceInput}
                  type="text"
                  readOnly
                  autoComplete="off"
                  spellCheck={false}
                  value={issued.reference}
                  className={`${inputClass()} font-mono`}
                  onFocus={(event) => event.currentTarget.select()}
                />
              </div>
              <p className="text-muted-foreground">
                {fill(t.transfer.expiresAt, { time: dateTime(t, issued.expiresAt) })}
              </p>
              <p className="text-muted-foreground">{t.transfer.onceNote}</p>
              <ShortMessage>{copyMessage}</ShortMessage>
            </>
          ) : (
            <>
              <Notice type="warning" title={t.transfer.warning} />
              <p>{t.transfer.expiryNote}</p>
              <p>{t.transfer.parentNote}</p>
            </>
          )}
        </Dialog>
      ) : null}
    </Frame>
  );
}
