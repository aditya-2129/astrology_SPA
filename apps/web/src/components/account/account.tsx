"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import type { AccountView } from "@arthaveda/accounts/contract";
import { Button, Dialog, Field, Notice, buttonClass } from "@/components/admin/ui";
import { StepTitle } from "@/components/checkout/frame";
import { accountFetch, openPage, type AccountProblem } from "@/lib/account-client";
import { accountProblem } from "@/lib/account-text";
import { STAGES, orderTime } from "@/lib/checkout-text";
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

const DIALOGS = {
  "cancel-change": {
    title: "Stop this change?",
    body: "Your number stays as it is. This also ends your recovery code. Make a new one afterwards.",
    confirm: "Stop this change",
    path: "account/cancel-change",
    send: { withoutCode: false },
    said: "The change was stopped. Make a new recovery code now.",
  },
  "sign-out-everywhere": {
    title: "Sign out everywhere?",
    body: "This ends the sign-in in every browser, also in this one.",
    confirm: "Sign out everywhere",
    path: "account/sign-out",
    send: { scope: "everywhere", forget: false },
    said: "",
  },
  remember: {
    title: "Remember this browser?",
    body: "Choose this only on your own phone or computer. For 180 days a WhatsApp message is then enough to sign in here, without the recovery code.",
    confirm: "Remember it",
    path: "account/remember-browser",
    send: {},
    said: "This browser is remembered.",
  },
  "forget-others": {
    title: "Forget the other browsers?",
    body: "They need your recovery code for the next sign-in.",
    confirm: "Forget the others",
    path: "account/forget-browser",
    send: { scope: "others" },
    said: "The other browsers were forgotten.",
  },
  "recovery-code": {
    title: "Make a new recovery code?",
    body: "The old one stops working.",
    confirm: "Make a new code",
    path: "account/recovery-code",
    send: {},
    said: "",
  },
  delete: {
    title: "Delete your account?",
    body: "This deletes your number and signs you out everywhere. Orders stay as guest orders and are deleted on their normal date. It cannot be undone.",
    confirm: "Delete account",
    path: "account/delete",
    send: { confirm: true },
    said: "",
  },
} as const;

function Part({ title, children }: { title: string; children: ReactNode }) {
  const id = `part-${title.toLowerCase().replaceAll(" ", "-")}`;
  return (
    <section
      aria-labelledby={id}
      className="flex flex-col items-start gap-3 border-t border-border pt-5"
    >
      <h2 id={id} className="text-lg font-semibold">
        {title}
      </h2>
      {children}
    </section>
  );
}

export function Account({ view: first, simulated }: { view: AccountView; simulated: boolean }) {
  const [view, setView] = useState(first);
  const [asking, setAsking] = useState<Asking | null>(null);
  const [problem, setProblem] = useState<AccountProblem | null>(null);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState("");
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
  async function refresh(text: string) {
    const answer = await accountFetch<AccountView>("account");
    if (answer.ok) setView(answer.data);
    else if (answer.code === "signed_out") return setGone("lost");
    else setProblem(answer);
    setAsking(null);
    setSaid(text);
  }

  async function act(withoutCode = false) {
    if (!asking) return;
    if (typeof asking === "object") {
      const done = await run("account/orders/unlink", { order: asking.remove });
      if (done) await refresh("The order was removed from your account.");
      return;
    }
    if (asking === "change-number") {
      const done = await run("account/change-number", { phone, code: recovery });
      if (done) openPage("/sign-in");
      return;
    }
    const { path, send, said: text } = DIALOGS[asking];
    const done = await run<{ code?: string }>(path, withoutCode ? { withoutCode } : send);
    if (!done) return;
    if (asking === "sign-out-everywhere") return setGone("out");
    if (asking === "delete") return setGone("deleted");
    if (asking === "recovery-code") {
      setAsking(null);
      return setCode(done.data.code!);
    }
    await refresh(text);
  }
  async function signOut() {
    if (await run("account/sign-out", { scope: "here", forget: false })) setGone("out");
  }
  async function forgetThis() {
    const done = await run("account/forget-browser", { scope: "this" });
    if (done) await refresh("This browser was forgotten.");
  }

  if (gone === "lost") {
    return <AccountStopped problem={{ code: "signed_out" }} simulated={simulated} />;
  }
  if (gone) {
    const deleted = gone === "deleted";
    return (
      <AccountFrame simulated={simulated}>
        <StepTitle key={gone} focus>
          {deleted ? "Account deleted" : "You are signed out"}
        </StepTitle>
        <p>
          {deleted
            ? "Your number was deleted. Orders can still be opened in the browser that placed them."
            : view.remembered
              ? "This browser is still remembered. You can sign in again with a WhatsApp message."
              : "To sign in again you need a WhatsApp message and your recovery code."}
        </p>
      </AccountFrame>
    );
  }
  if (code) {
    return (
      <AccountFrame simulated={simulated}>
        <StepTitle key="code" focus>
          Save your recovery code
        </StepTitle>
        <RecoveryCode code={code}>
          <Button
            kind="main"
            className="self-start"
            onClick={() => {
              setCode(null);
              void refresh("Your new recovery code works now. The old one does not.");
            }}
          >
            I have saved it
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
      : DIALOGS[asking];
  const dialogTitle = needsRecent
    ? accountProblem({ code: "recent_needed" })[0]
    : typeof asking === "object" && asking
      ? `Remove order ${asking.orderNumber}?`
      : (words?.title ?? "Change your number");
  const confirm =
    typeof asking === "object" ? "Remove from account" : (words?.confirm ?? "Continue");

  return (
    <AccountFrame simulated={simulated}>
      <StepTitle>Your account</StepTitle>
      <p role="status" className={said ? "font-semibold text-success" : "sr-only"}>
        {said}
      </p>
      {asking ? null : <Problem ref={alert} problem={problem} />}
      {view.numberChangesAt ? (
        <Notice
          type="warning"
          title="Someone asked to change your number."
          action={<Button onClick={() => ask("cancel-change")}>Stop this change</Button>}
        >
          It can change after {orderTime(view.numberChangesAt)} (India). If this was not you, stop
          it now.
        </Notice>
      ) : null}
      {view.hasRecoveryCode ? null : (
        <Notice
          type="warning"
          title="You have no recovery code."
          action={<Button onClick={() => ask("recovery-code")}>Make a recovery code</Button>}
        >
          Without one you can&apos;t open this account in another browser.
        </Notice>
      )}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <p className="font-semibold">Number ending {view.ending}</p>
        <Button onClick={() => ask("change-number")}>Change number</Button>
      </div>

      <Part title="Orders">
        {view.orders.length === 0 ? (
          <p>No orders here yet. Open an order in this browser and press Add to my account.</p>
        ) : (
          <ul className="flex w-full flex-col gap-3">
            {view.orders.map((order) => (
              <li
                key={order.id}
                className="flex flex-col items-start gap-1 rounded-lg border border-border p-3"
              >
                <p className="font-semibold wrap-anywhere">{order.product}</p>
                <p className="wrap-anywhere">{order.orderNumber}</p>
                <p className="text-muted-foreground">
                  {STAGES[order.status][0]}, ordered {orderTime(order.placedAt)} (India)
                </p>
                {order.hasReport ? (
                  <a
                    href={`/account/orders/${order.id}/report`}
                    className={buttonClass("main")}
                    aria-label={`Read your report, order ${order.orderNumber}`}
                  >
                    Read your report
                  </a>
                ) : null}
                <Button
                  aria-label={`Remove order ${order.orderNumber} from account`}
                  onClick={() => ask({ remove: order.id, orderNumber: order.orderNumber })}
                >
                  Remove from account
                </Button>
              </li>
            ))}
          </ul>
        )}
      </Part>

      <Part title="Signed-in browsers">
        <ul className="flex flex-col gap-2">
          {view.sessions.map((session) => (
            <li key={`${session.startedAt}${session.current}`}>
              <span className="font-semibold">{session.label}</span>, since{" "}
              {orderTime(session.startedAt)} (India)
              {session.current ? ". This browser" : ""}
            </li>
          ))}
        </ul>
        <div className="flex flex-wrap gap-2">
          <Button busy={busy && !asking} onClick={() => void signOut()}>
            Sign out
          </Button>
          <Button onClick={() => ask("sign-out-everywhere")}>Sign out everywhere</Button>
        </div>
      </Part>

      <Part title="Remembered browsers">
        <p>
          {view.remembered
            ? "This browser is remembered. A WhatsApp message is enough to sign in here."
            : "This browser is not remembered. Signing in here needs your recovery code."}
        </p>
        <div className="flex flex-wrap gap-2">
          {view.remembered ? (
            <Button busy={busy && !asking} onClick={() => void forgetThis()}>
              Forget this browser
            </Button>
          ) : (
            <Button onClick={() => ask("remember")}>Remember this browser</Button>
          )}
          {view.otherBrowsers > 0 ? (
            <Button onClick={() => ask("forget-others")}>
              Forget the others ({view.otherBrowsers})
            </Button>
          ) : null}
        </div>
      </Part>

      {view.hasRecoveryCode ? (
        <Part title="Recovery code">
          <p>It opens this account in another browser. The old one stops working.</p>
          <Button onClick={() => ask("recovery-code")}>Make a new recovery code</Button>
        </Part>
      ) : null}

      <Part title="Delete account">
        <p>
          This deletes your number and signs you out everywhere. Orders stay as guest orders and are
          deleted on their normal date.
        </p>
        <Button onClick={() => ask("delete")}>Delete account</Button>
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
                  Sign in again
                </a>
              ) : (
                <Button
                  kind={asking === "delete" ? "danger" : "main"}
                  busy={busy}
                  busyText="One moment…"
                  onClick={() => void act()}
                >
                  {confirm}
                </Button>
              )}
              {stopping ? (
                <Button busy={busy} busyText="One moment…" onClick={() => void act(true)}>
                  Stop it without signing in
                </Button>
              ) : null}
              <Button
                onClick={() => {
                  if (busy) return;
                  setAsking(null);
                  setProblem(null);
                }}
              >
                Go back
              </Button>
            </>
          }
        >
          {needsRecent ? (
            <>
              {problem?.code !== "recent_needed" ? <Problem ref={alert} problem={problem} /> : null}
              {stopping ? (
                <p>
                  Sign in again now. If we ask for your recovery code, using it stops the change and
                  gives you a new code. If not, stop the change right after. If you can&apos;t sign
                  in, you can still stop it here. Your recovery code then ends, so you may not be
                  able to open this account again.
                </p>
              ) : (
                <p>
                  {accountProblem({ code: "recent_needed" })[1]}{" "}
                  {view.remembered ? "" : "Keep your recovery code ready."}
                </p>
              )}
            </>
          ) : (
            <>
              <Problem ref={alert} problem={problem} />
              {asking === "change-number" ? (
                <>
                  <p>
                    You then send a WhatsApp message from the new number. Afterwards you get a new
                    recovery code and other browsers are signed out.
                  </p>
                  <Field
                    label="New mobile number"
                    type="tel"
                    inputMode="tel"
                    autoComplete="off"
                    value={phone}
                    onChange={(event) => setPhone(event.target.value)}
                  />
                  <Field
                    label="Recovery code"
                    autoComplete="off"
                    autoCapitalize="characters"
                    spellCheck={false}
                    value={recovery}
                    onChange={(event) => setRecovery(event.target.value)}
                  />
                </>
              ) : (
                <p>
                  {words?.body ??
                    "It is no longer shown here. The order itself continues, and you can add it again from its own page."}
                </p>
              )}
            </>
          )}
        </Dialog>
      ) : null}
    </AccountFrame>
  );
}
