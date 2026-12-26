"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import type { AccountView } from "@arthaveda/accounts/contract";
import { StepTitle } from "@/components/site/frame";
import { Rich, useSite } from "@/components/site/texts";
import { Button } from "@/components/ui/button";
import { buttonClass } from "@/components/ui/button-class";
import { Dialog } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Notice, ShortMessage } from "@/components/ui/notice";
import { accountFetch, openPage, type AccountProblem } from "@/lib/account-client";
import { fill } from "@/lib/fill";
import { accountProblem, dateTime } from "@/lib/page-text";
import type { Texts } from "@/text/en";
import { AccountFrame, AccountStopped, Problem, RecoveryCode } from "./parts";

type Asking =
  | "change-number"
  | "cancel-change"
  | "sign-out-everywhere"
  | "remember"
  | "forget-others"
  | "recovery-code"
  | "delete"
  | { readonly remove: string; readonly orderNumber: string };

/** These need a sign-in within the last 10 minutes. The server decides, this only asks earlier. */
const RECENT: readonly Asking[] = [
  "change-number",
  "remember",
  "forget-others",
  "recovery-code",
  "delete",
];

/** Where each goes and what is sent. The words stand under the same names. */
const DIALOGS = {
  "cancel-change": { path: "account/cancel-change", send: { withoutCode: false } },
  "sign-out-everywhere": { path: "account/sign-out", send: { scope: "everywhere", forget: false } },
  remember: { path: "account/remember-browser", send: {} },
  "forget-others": { path: "account/forget-browser", send: { scope: "others" } },
  "recovery-code": { path: "account/recovery-code", send: {} },
  delete: { path: "account/delete", send: { confirm: true } },
} as const;
/** What was just done, until its words are chosen in the language of the page. */
type Said = keyof typeof DIALOGS | "removed" | "forgotten" | "newCodeWorks" | "";

function Part({ title, children }: { title: string; children: ReactNode }) {
  const id = useId();
  return (
    <section
      aria-labelledby={id}
      className="flex flex-col items-start gap-3 border-t border-border pt-6"
    >
      <h2 id={id} className="type-section">
        {title}
      </h2>
      {children}
    </section>
  );
}

function saidText(t: Texts, said: Said): string {
  if (said === "") return "";
  if (said === "removed" || said === "forgotten" || said === "newCodeWorks") return t.account[said];
  return t.dialogs[said].said;
}
/** The server writes "Chrome on Android" for every language. */
function browserName(t: Texts, label: string): string {
  const [browser, system] = label.split(" on ");
  return browser && system ? fill(t.account.browserOn, { browser, system }) : label;
}

export function Account({ view: first, simulated }: { view: AccountView; simulated: boolean }) {
  const { t } = useSite();
  const [view, setView] = useState(first);
  const [asking, setAsking] = useState<Asking | null>(null);
  const [problem, setProblem] = useState<AccountProblem | null>(null);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<Said>("");
  const [code, setCode] = useState<string | null>(null);
  const [gone, setGone] = useState<"out" | "deleted" | "lost" | null>(null);
  const [phone, setPhone] = useState("");
  const [recovery, setRecovery] = useState("");
  const alert = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (problem) alert.current?.focus();
  }, [problem]);

  const ask = (what: Asking) => {
    setProblem(null);
    setSaid("");
    setAsking(what);
  };
  async function run<T>(path: string, body: object): Promise<{ readonly data: T } | null> {
    if (busy) return null;
    setBusy(true);
    setProblem(null);
    const answer = await accountFetch<T>(path, body);
    setBusy(false);
    if (answer.ok) return { data: answer.data };
    if (answer.code === "signed_out") setGone("lost");
    else setProblem(answer);
    return null;
  }
  async function refresh(done: Said) {
    const answer = await accountFetch<AccountView>("account");
    if (answer.ok) setView(answer.data);
    else if (answer.code === "signed_out") return setGone("lost");
    else setProblem(answer);
    setAsking(null);
    setSaid(done);
  }

  async function act(withoutCode = false) {
    if (!asking) return;
    if (typeof asking === "object") {
      const done = await run("account/orders/unlink", { order: asking.remove });
      if (done) await refresh("removed");
      return;
    }
    if (asking === "change-number") {
      const done = await run("account/change-number", { phone, code: recovery });
      if (done) openPage("/sign-in");
      return;
    }
    const { path, send } = DIALOGS[asking];
    const done = await run<{ code?: string }>(path, withoutCode ? { withoutCode } : send);
    if (!done) return;
    if (asking === "sign-out-everywhere") return setGone("out");
    if (asking === "delete") return setGone("deleted");
    if (asking === "recovery-code") {
      setAsking(null);
      return setCode(done.data.code!);
    }
    await refresh(asking);
  }
  async function signOut() {
    if (await run("account/sign-out", { scope: "here", forget: false })) setGone("out");
  }
  async function forgetThis() {
    const done = await run("account/forget-browser", { scope: "this" });
    if (done) await refresh("forgotten");
  }

  if (gone === "lost") {
    return <AccountStopped problem={{ code: "signed_out" }} simulated={simulated} />;
  }
  if (gone) {
    const deleted = gone === "deleted";
    return (
      <AccountFrame simulated={simulated}>
        <StepTitle key={gone} focus>
          {deleted ? t.account.deletedTitle : t.account.outTitle}
        </StepTitle>
        <p>
          {deleted
            ? t.account.deletedBody
            : view.remembered
              ? t.account.outRemembered
              : t.account.outForgotten}
        </p>
      </AccountFrame>
    );
  }
  if (code) {
    return (
      <AccountFrame simulated={simulated} closed>
        <StepTitle key="code" focus>
          {t.signIn.codeTitle}
        </StepTitle>
        <RecoveryCode code={code}>
          <Button
            kind="main"
            className="self-start"
            onClick={() => {
              setCode(null);
              void refresh("newCodeWorks");
            }}
          >
            {t.signIn.saved}
          </Button>
        </RecoveryCode>
      </AccountFrame>
    );
  }

  const needsRecent =
    asking !== null &&
    (problem?.code === "recent_needed" ||
      (!view.recent && (RECENT.includes(asking) || asking === "cancel-change")));
  const stopping = needsRecent && asking === "cancel-change";
  const words =
    asking === null || typeof asking === "object" || asking === "change-number"
      ? null
      : t.dialogs[asking];
  const dialogTitle = needsRecent
    ? accountProblem(t, { code: "recent_needed" })[0]
    : typeof asking === "object" && asking
      ? fill(t.account.removeTitle, { number: asking.orderNumber })
      : (words?.title ?? t.account.changeTitle);
  const confirm =
    typeof asking === "object" ? t.account.remove : (words?.confirm ?? t.account.continue);

  return (
    <AccountFrame simulated={simulated}>
      <StepTitle>{t.account.title}</StepTitle>
      <ShortMessage>{saidText(t, said)}</ShortMessage>
      {asking ? null : <Problem ref={alert} problem={problem} />}
      {view.numberChangesAt ? (
        <Notice
          type="warning"
          title={t.account.changeWarning}
          action={<Button onClick={() => ask("cancel-change")}>{t.account.stopChange}</Button>}
        >
          {fill(t.account.changeWhen, { time: dateTime(t, view.numberChangesAt) })}
        </Notice>
      ) : null}
      {view.hasRecoveryCode ? null : (
        <Notice
          type="warning"
          title={t.account.noCode}
          action={<Button onClick={() => ask("recovery-code")}>{t.account.makeCode}</Button>}
        >
          {t.account.noCodeBody}
        </Notice>
      )}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <p className="font-semibold">{fill(t.account.ending, { ending: view.ending })}</p>
        <Button onClick={() => ask("change-number")}>{t.account.changeNumber}</Button>
      </div>

      <Part title={t.account.orders}>
        {view.orders.length === 0 ? (
          <p>{t.account.noOrders}</p>
        ) : (
          <ul className="flex w-full flex-col gap-3">
            {view.orders.map((order) => (
              <li
                key={order.id}
                className="flex flex-col items-start gap-2 border border-border p-4"
              >
                <p className="font-semibold wrap-anywhere">{order.product}</p>
                <p className="wrap-anywhere">{order.orderNumber}</p>
                <p className="text-muted-foreground">
                  {fill(t.account.orderLine, {
                    stage: t.stages[order.status][0],
                    time: dateTime(t, order.placedAt),
                  })}
                </p>
                {order.hasReport ? (
                  <a
                    href={`/account/orders/${order.id}/report`}
                    className={buttonClass("main")}
                    aria-label={fill(t.account.readLabel, { number: order.orderNumber })}
                  >
                    {t.account.read}
                  </a>
                ) : null}
                <Button
                  aria-label={fill(t.account.removeLabel, { number: order.orderNumber })}
                  onClick={() => ask({ remove: order.id, orderNumber: order.orderNumber })}
                >
                  {t.account.remove}
                </Button>
              </li>
            ))}
          </ul>
        )}
      </Part>

      <Part title={t.account.sessions}>
        <ul className="flex flex-col gap-2">
          {view.sessions.map((session) => (
            <li key={`${session.startedAt}${session.current}`}>
              <Rich
                text={session.current ? t.account.sessionHere : t.account.session}
                values={{
                  browser: <span className="font-semibold">{browserName(t, session.label)}</span>,
                  time: dateTime(t, session.startedAt),
                }}
              />
            </li>
          ))}
        </ul>
        <div className="flex flex-wrap gap-2">
          <Button busy={busy && !asking} onClick={() => void signOut()}>
            {t.account.signOut}
          </Button>
          <Button onClick={() => ask("sign-out-everywhere")}>{t.account.signOutAll}</Button>
        </div>
      </Part>

      <Part title={t.account.browsers}>
        <p>{view.remembered ? t.account.isRemembered : t.account.notRemembered}</p>
        <div className="flex flex-wrap gap-2">
          {view.remembered ? (
            <Button busy={busy && !asking} onClick={() => void forgetThis()}>
              {t.account.forgetThis}
            </Button>
          ) : (
            <Button onClick={() => ask("remember")}>{t.account.remember}</Button>
          )}
          {view.otherBrowsers > 0 ? (
            <Button onClick={() => ask("forget-others")}>
              {fill(t.account.forgetOthers, { n: view.otherBrowsers })}
            </Button>
          ) : null}
        </div>
      </Part>

      {view.hasRecoveryCode ? (
        <Part title={t.account.code}>
          <p>{t.account.codeBody}</p>
          <Button onClick={() => ask("recovery-code")}>{t.account.newCode}</Button>
        </Part>
      ) : null}

      <Part title={t.account.delete}>
        <p>{t.account.deleteBody}</p>
        <Button onClick={() => ask("delete")}>{t.account.delete}</Button>
      </Part>

      {asking ? (
        <Dialog
          title={dialogTitle}
          busy={busy}
          onClose={() => {
            setAsking(null);
            setProblem(null);
          }}
          buttons={
            <>
              {needsRecent ? (
                <a className={buttonClass("main")} href="/sign-in">
                  {t.account.signInAgain}
                </a>
              ) : (
                <Button
                  kind={asking === "delete" ? "danger" : "main"}
                  busy={busy}
                  busyText={t.frame.moment}
                  onClick={() => void act()}
                >
                  {confirm}
                </Button>
              )}
              {stopping ? (
                <Button busy={busy} busyText={t.frame.moment} onClick={() => void act(true)}>
                  {t.account.stopWithout}
                </Button>
              ) : null}
              <Button
                onClick={() => {
                  if (busy) return;
                  setAsking(null);
                  setProblem(null);
                }}
              >
                {t.account.goBack}
              </Button>
            </>
          }
        >
          {needsRecent ? (
            <>
              {problem?.code !== "recent_needed" ? <Problem ref={alert} problem={problem} /> : null}
              {stopping ? (
                <p>{t.account.stopBody}</p>
              ) : (
                <p>
                  {accountProblem(t, { code: "recent_needed" })[1]}{" "}
                  {view.remembered ? "" : t.account.keepReady}
                </p>
              )}
            </>
          ) : (
            <>
              <Problem ref={alert} problem={problem} />
              {asking === "change-number" ? (
                <>
                  <p>{t.account.changeBody}</p>
                  <Field
                    label={t.account.newNumber}
                    type="tel"
                    inputMode="tel"
                    autoComplete="off"
                    value={phone}
                    onChange={(event) => setPhone(event.target.value)}
                  />
                  <Field
                    label={t.account.code}
                    autoComplete="off"
                    autoCapitalize="characters"
                    spellCheck={false}
                    value={recovery}
                    onChange={(event) => setRecovery(event.target.value)}
                  />
                </>
              ) : (
                <p>{words?.body ?? t.account.removeBody}</p>
              )}
            </>
          )}
        </Dialog>
      ) : null}
    </AccountFrame>
  );
}
