"use client";

/** Every step in one page. What was typed stays in memory only. */
import { useEffect, useRef, useState, type FormEvent } from "react";
import type {
  FinishResult,
  SignInPageData,
  SignInStatus,
  SignInView,
} from "@arthaveda/accounts/contract";
import { StepTitle } from "@/components/site/frame";
import { PrivacyNotice } from "@/components/site/privacy-notice";
import { Rich, useSite } from "@/components/site/texts";
import { Button } from "@/components/ui/button";
import { buttonClass } from "@/components/ui/button-class";
import { Check, Field, FieldError } from "@/components/ui/field";
import { Notice } from "@/components/ui/notice";
import { QrCode } from "@/components/ui/qr-code";
import {
  accountFetch,
  openPage,
  type AccountAnswer,
  type AccountProblem,
} from "@/lib/account-client";
import { fill } from "@/lib/fill";
import { accountProblem, clockTime, dateTime } from "@/lib/page-text";
import { AccountFrame, CopyButton, Problem, RecoveryCode } from "./parts";

type Step =
  | SignInView
  | { readonly step: "choose" }
  | { readonly step: "new" }
  | { readonly step: "code"; readonly code: string }
  | { readonly step: "waiting"; readonly opensAt: string };

const REMIND_MS = 60_000;
const SLOWEST_MS = 10_000;

export function SignIn({ data, simulated }: { data: SignInPageData; simulated: boolean }) {
  const { t, home } = useSite();
  const [step, setStep] = useState<Step>(data.view);
  const [moved, setMoved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<AccountProblem | null>(null);
  const [phone, setPhone] = useState("");
  const [recovery, setRecovery] = useState("");
  /** The version that was agreed to. In another language it is another text, and asks again. */
  const [agreedTo, setAgreedTo] = useState<string | null>(null);
  const agreed = data.notice !== null && agreedTo === data.notice.version;
  const [saved, setSaved] = useState(false);
  const [late, setLate] = useState(false);
  const alert = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const agree = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!problem) return;
    if (problem.code === "phone_invalid" || problem.code === "phone_country")
      field.current?.focus();
    else if (problem.code === "agreement_missing") agree.current?.focus();
    else alert.current?.focus();
  }, [problem]);

  function go(next: Step) {
    setProblem(null);
    setMoved(true);
    setLate(false);
    setStep(next);
  }

  // Asks whether the message arrived: often at first, and only while someone is looking.
  const sending = step.step === "send" ? step : null;
  useEffect(() => {
    if (!sending) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let pause = 2_000;
    const began = performance.now();
    const again = () => {
      clearTimeout(timer);
      if (!stopped && !document.hidden) timer = setTimeout(() => void look(), pause);
    };
    async function look() {
      const answer = await accountFetch<SignInStatus>("signin/status");
      if (stopped) return;
      if (answer.ok && answer.data.state !== "waiting") {
        const { data: status } = answer;
        const { purpose, endsAt, ending } = sending!;
        if (status.state === "verified") return go({ step: "confirm", purpose, endsAt, ending });
        if (status.state === "stopped") {
          return go({ step: "stopped", purpose, reason: status.reason });
        }
        return go({ step: "number" });
      }
      if (performance.now() - began > REMIND_MS) setLate(true);
      pause = Math.min(pause * 1.2, SLOWEST_MS);
      again();
    }
    // Coming back from WhatsApp: look at once.
    const seen = () => {
      clearTimeout(timer);
      if (!document.hidden) void look();
    };
    again();
    document.addEventListener("visibilitychange", seen);
    return () => {
      stopped = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", seen);
    };
  }, [sending]);

  async function send<T>(path: string, body: object, then: (data: T) => void) {
    if (busy) return;
    setBusy(true);
    setProblem(null);
    const answer: AccountAnswer<T> = await accountFetch<T>(path, body);
    setBusy(false);
    if (answer.ok) then(answer.data);
    else setProblem(answer);
  }
  const finished = (result: FinishResult) => {
    if (result.next === "account") openPage("/account");
    else if (result.next === "choose") go({ step: "choose" });
    else if (result.next === "waiting") go({ step: "waiting", opensAt: result.opensAt });
    else go({ step: "code", code: result.code });
  };
  const restart = () => send("signin/cancel", {}, () => go({ step: "number" }));
  const submit = (run: () => void) => (event: FormEvent) => {
    event.preventDefault();
    run();
  };

  const title = step.step === "stopped" ? t.stopped[step.reason][0] : t.signIn[`${step.step}Title`];
  const onField = problem?.code === "phone_invalid" || problem?.code === "phone_country";
  return (
    <AccountFrame simulated={simulated} closed={step.step === "code"}>
      <StepTitle key={step.step} focus={moved}>
        {title}
      </StepTitle>
      {onField || problem?.code === "agreement_missing" ? null : (
        <Problem ref={alert} problem={problem} />
      )}
      {problem?.code === "signin_ended" ? (
        <Button className="self-start" kind="main" busy={busy} onClick={() => void restart()}>
          {t.signIn.startAgain}
        </Button>
      ) : null}

      {step.step === "number" ? (
        <form
          method="post"
          noValidate
          className="flex flex-col gap-4"
          onSubmit={submit(() => void send<SignInView>("signin/start", { phone }, go))}
        >
          {data.signedIn ? (
            <Notice
              title={t.signIn.signedIn}
              action={
                <a className={buttonClass("secondary")} href="/account">
                  {t.signIn.openAccount}
                </a>
              }
            />
          ) : null}
          <p>{t.signIn.how}</p>
          <Field
            ref={field}
            label={t.signIn.phone}
            hint={t.signIn.phoneHint}
            type="tel"
            inputMode="tel"
            autoComplete="tel-national"
            value={phone}
            error={onField ? accountProblem(t, problem!)[0] : undefined}
            onChange={(event) => setPhone(event.target.value)}
          />
          <Button
            type="submit"
            kind="main"
            className="self-start"
            busy={busy}
            busyText={t.frame.moment}
          >
            {t.signIn.continue}
          </Button>
          <p className="text-muted-foreground">{t.signIn.withoutAccount}</p>
        </form>
      ) : null}

      {step.step === "send" ? (
        <>
          <p>
            <Rich
              text={t.signIn.sendFrom}
              values={{ ending: step.ending, time: <strong>{clockTime(step.endsAt)}</strong> }}
            />
          </p>
          <div className="grid gap-5 md:grid-cols-[1fr_auto]">
            <div className="flex min-w-0 flex-col gap-4">
              <p
                data-testid="message"
                className="border border-border bg-surface p-4 whitespace-pre-line wrap-anywhere select-all"
              >
                {step.message.split(/(\S+-\S+-\S+)/).map((part, i) => (
                  // The code stays on one line, so nobody reads only half of it.
                  <span key={i} className={i % 2 ? "inline-block" : undefined}>
                    {part}
                  </span>
                ))}
              </p>
              {step.link ? (
                <a
                  className={buttonClass("main")}
                  href={step.link}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {t.signIn.openWhatsApp}
                </a>
              ) : (
                <Notice title={t.signIn.simulator}>{t.signIn.simulatorBody}</Notice>
              )}
              <CopyButton text={step.message}>{t.signIn.copyText}</CopyButton>
            </div>
            <figure className="hidden w-64 flex-col gap-2 md:flex">
              <QrCode qr={step.qr} label={t.signIn.qr} />
              <figcaption className="type-small text-muted-foreground">
                {t.signIn.qrHint}
              </figcaption>
            </figure>
          </div>
          <p role="status">{late ? t.signIn.late : t.signIn.waiting}</p>
          <div className="flex flex-wrap gap-2">
            {step.purpose === "sign_in" ? (
              <Button busy={busy} onClick={() => void restart()}>
                {t.signIn.otherNumber}
              </Button>
            ) : null}
            <Button
              busy={busy}
              onClick={() =>
                void send("signin/cancel", {}, () =>
                  openPage(step.purpose === "sign_in" ? home : "/account"),
                )
              }
            >
              {t.signIn.cancel}
            </Button>
          </div>
        </>
      ) : null}

      {step.step === "confirm" ? (
        <>
          <p>
            {fill(t.signIn.cameFrom, { ending: step.ending })}{" "}
            {step.purpose === "sign_in" ? t.signIn.confirmSignIn : t.signIn.confirmChange}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button
              kind="main"
              busy={busy}
              busyText={t.frame.moment}
              onClick={() => void send("signin/finish", { choice: "continue" }, finished)}
            >
              {t.signIn.continue}
            </Button>
            <Button onClick={() => void restart()}>{t.signIn.notMe}</Button>
          </div>
        </>
      ) : null}

      {step.step === "choose" ? (
        <>
          <section aria-labelledby="have-code" className="flex flex-col gap-3">
            <h2 id="have-code" className="type-sub">
              {t.signIn.haveCode}
            </h2>
            <form
              method="post"
              noValidate
              className="flex flex-col gap-3"
              onSubmit={submit(() => void send("signin/recover", { code: recovery }, finished))}
            >
              <Field
                label={t.signIn.recoveryCode}
                hint={t.signIn.recoveryHint}
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
                value={recovery}
                onChange={(event) => setRecovery(event.target.value)}
              />
              <Button type="submit" className="self-start" busy={busy} busyText={t.frame.moment}>
                {t.signIn.openAccount}
              </Button>
            </form>
          </section>
          <section aria-labelledby="no-code" className="flex flex-col items-start gap-3">
            <h2 id="no-code" className="type-sub">
              {t.signIn.noCode}
            </h2>
            <p>{t.signIn.staysClosed}</p>
            <Button onClick={() => !busy && go({ step: "new" })}>{t.signIn.startNew}</Button>
          </section>
        </>
      ) : null}

      {step.step === "new" && !data.notice ? (
        <>
          <p>{t.signIn.noNewAccounts}</p>
          <Button className="self-start" onClick={() => !busy && go({ step: "choose" })}>
            {t.signIn.back}
          </Button>
        </>
      ) : null}

      {step.step === "new" && data.notice ? (
        <form
          method="post"
          noValidate
          className="flex flex-col gap-4"
          onSubmit={submit(() => {
            if (!agreed) return setProblem({ code: "agreement_missing" });
            void send(
              "signin/finish",
              { choice: "new", noticeVersion: data.notice!.version, agree: true },
              finished,
            );
          })}
        >
          <PrivacyNotice notice={data.notice} />
          <div>
            <Check
              ref={agree}
              label={data.notice.agreement}
              checked={agreed}
              aria-invalid={problem?.code === "agreement_missing" || undefined}
              aria-describedby={problem?.code === "agreement_missing" ? "agree-error" : undefined}
              onChange={(event) => setAgreedTo(event.target.checked ? data.notice!.version : null)}
            />
            {problem?.code === "agreement_missing" ? (
              <FieldError id="agree-error">{t.accountProblems.agreement_missing[0]}</FieldError>
            ) : null}
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" kind="main" busy={busy} busyText={t.frame.moment}>
              {t.signIn.create}
            </Button>
            <Button onClick={() => !busy && go({ step: "choose" })}>{t.signIn.back}</Button>
          </div>
        </form>
      ) : null}

      {step.step === "code" ? (
        <RecoveryCode code={step.code}>
          <Check
            label={t.signIn.saved}
            checked={saved}
            onChange={(event) => setSaved(event.target.checked)}
          />
          <Button
            kind="main"
            className="self-start"
            disabled={!saved}
            onClick={() => openPage("/account")}
          >
            {t.signIn.toAccount}
          </Button>
        </RecoveryCode>
      ) : null}

      {step.step === "waiting" ? (
        <>
          <p>{t.signIn.waitingWhy}</p>
          <p>
            <Rich
              text={t.signIn.waitingWhen}
              values={{ time: <strong>{dateTime(t, step.opensAt)}</strong> }}
            />
          </p>
        </>
      ) : null}

      {step.step === "waiting" || step.step === "choose" ? (
        <Button className="self-start" busy={busy} onClick={() => void restart()}>
          {t.signIn.otherNumber}
        </Button>
      ) : null}

      {step.step === "stopped" ? (
        <>
          <p>{t.stopped[step.reason][1]}</p>
          {step.purpose === "sign_in" ? (
            <Button kind="main" className="self-start" busy={busy} onClick={() => void restart()}>
              {t.signIn.startAgain}
            </Button>
          ) : (
            <Button
              kind="main"
              className="self-start"
              busy={busy}
              onClick={() => void send("signin/cancel", {}, () => openPage("/account"))}
            >
              {t.signIn.backToAccount}
            </Button>
          )}
        </>
      ) : null}
    </AccountFrame>
  );
}
