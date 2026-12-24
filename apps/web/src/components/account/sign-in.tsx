"use client";

/** Every step in one page. What was typed stays in memory only. */
import { useEffect, useRef, useState, type FormEvent } from "react";
import type {
  FinishResult,
  SignInPageData,
  SignInStatus,
  SignInView,
} from "@arthaveda/accounts/contract";
import { Button, Check, Field, FieldError, Notice, buttonClass } from "@/components/admin/ui";
import { StepTitle } from "@/components/checkout/frame";
import {
  accountFetch,
  openPage,
  type AccountAnswer,
  type AccountProblem,
} from "@/lib/account-client";
import { STOPPED, accountProblem, clockTime } from "@/lib/account-text";
import { orderTime } from "@/lib/checkout-text";
import { AccountFrame, CopyButton, Problem, RecoveryCode } from "./parts";

type Step =
  | SignInView
  | { readonly step: "choose" }
  | { readonly step: "new" }
  | { readonly step: "code"; readonly code: string }
  | { readonly step: "waiting"; readonly opensAt: string };

const TITLES: Record<Exclude<Step["step"], "stopped">, string> = {
  number: "Sign in with WhatsApp",
  send: "Send us this message",
  confirm: "We received your message",
  choose: "Have you used an account here before?",
  new: "Start a new account",
  code: "Save your recovery code",
  waiting: "Your account opens later",
};
const REMIND_MS = 60_000;
const SLOWEST_MS = 10_000;

export function SignIn({ data, simulated }: { data: SignInPageData; simulated: boolean }) {
  const [step, setStep] = useState<Step>(data.view);
  const [moved, setMoved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState(false);
  const [problem, setProblem] = useState<AccountProblem | null>(null);
  const [phone, setPhone] = useState("");
  const [recovery, setRecovery] = useState("");
  const [agreed, setAgreed] = useState(false);
  const [saved, setSaved] = useState(false);
  const [late, setLate] = useState(false);
  const alert = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const agree = useRef<HTMLInputElement>(null);

  // Before this, nothing may be typed: the page would lose it when it takes over.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => setReady(true), []);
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

  const title = step.step === "stopped" ? STOPPED[step.reason][0] : TITLES[step.step];
  const onField = problem?.code === "phone_invalid" || problem?.code === "phone_country";
  return (
    <AccountFrame simulated={simulated}>
      <StepTitle key={title} focus={moved}>
        {title}
      </StepTitle>
      {onField || problem?.code === "agreement_missing" ? null : (
        <Problem ref={alert} problem={problem} />
      )}
      {problem?.code === "signin_ended" ? (
        <Button className="self-start" kind="main" busy={busy} onClick={() => void restart()}>
          Start again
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
              title="You are signed in"
              action={
                <a className={buttonClass("secondary")} href="/account">
                  Open my account
                </a>
              }
            />
          ) : null}
          <p>You send us a WhatsApp message with a code. We never call you or ask for a code.</p>
          <Field
            ref={field}
            label="Your mobile number"
            hint="The number you use in WhatsApp, 10 digits."
            type="tel"
            inputMode="tel"
            autoComplete="tel-national"
            value={phone}
            error={onField ? accountProblem(problem!)[0] : undefined}
            onChange={(event) => setPhone(event.target.value)}
          />
          <Button
            type="submit"
            kind="main"
            className="self-start"
            busy={busy}
            busyText="One moment…"
            disabled={!ready}
          >
            Continue
          </Button>
          <p className="text-muted-foreground">You can order without signing in.</p>
        </form>
      ) : null}

      {step.step === "send" ? (
        <>
          <p>
            Send it from the number ending {step.ending}. The code works until{" "}
            <strong>{clockTime(step.endsAt)}</strong> (India).
          </p>
          <div className="grid gap-5 md:grid-cols-[1fr_auto]">
            <div className="flex min-w-0 flex-col gap-4">
              <p
                data-testid="message"
                className="rounded-lg border border-border bg-surface p-4 whitespace-pre-line wrap-anywhere select-all"
              >
                {step.message}
              </p>
              {step.link ? (
                <a
                  className={buttonClass("main")}
                  href={step.link}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Open WhatsApp
                </a>
              ) : (
                <Notice title="Simulator">
                  WhatsApp is not connected. Play the message with scripts/whatsapp-sim.ts.
                </Notice>
              )}
              <CopyButton text={step.message}>Copy the text</CopyButton>
            </div>
            <figure className="hidden w-56 flex-col gap-2 md:flex">
              <svg
                role="img"
                aria-label="QR code that opens WhatsApp with this message"
                viewBox={`0 0 ${step.qr.size} ${step.qr.size}`}
                shapeRendering="crispEdges"
                className="w-full rounded-lg border border-border"
              >
                <rect width="100%" height="100%" fill="#ffffff" />
                <path d={step.qr.path} fill="#000000" />
              </svg>
              <figcaption className="text-sm text-muted-foreground">
                Or scan this with your phone&apos;s camera.
              </figcaption>
            </figure>
          </div>
          <p role="status">
            {late
              ? "Nothing has arrived yet. Send the text unchanged, from the number you typed."
              : "Waiting for your message. This page changes by itself."}
          </p>
          <div className="flex flex-wrap gap-2">
            {step.purpose === "sign_in" ? (
              <Button busy={busy} onClick={() => void restart()}>
                Use another number
              </Button>
            ) : null}
            <Button
              busy={busy}
              onClick={() =>
                void send("signin/cancel", {}, () =>
                  openPage(step.purpose === "sign_in" ? "/" : "/account"),
                )
              }
            >
              Cancel
            </Button>
          </div>
        </>
      ) : null}

      {step.step === "confirm" ? (
        <>
          <p>
            It came from the number ending {step.ending}.{" "}
            {step.purpose === "sign_in"
              ? "Continue only if you are signing in here yourself."
              : "Continue only if you want to use this number for your account."}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button
              kind="main"
              busy={busy}
              busyText="One moment…"
              disabled={!ready}
              onClick={() => void send("signin/finish", { choice: "continue" }, finished)}
            >
              Continue
            </Button>
            <Button onClick={() => void restart()} disabled={!ready}>
              This wasn&apos;t me
            </Button>
          </div>
        </>
      ) : null}

      {step.step === "choose" ? (
        <>
          <section aria-labelledby="have-code" className="flex flex-col gap-3">
            <h2 id="have-code" className="text-lg font-semibold">
              Yes, I have a recovery code
            </h2>
            <form
              method="post"
              noValidate
              className="flex flex-col gap-3"
              onSubmit={submit(() => void send("signin/recover", { code: recovery }, finished))}
            >
              <Field
                label="Recovery code"
                hint="20 letters and numbers, from when you created the account."
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
                value={recovery}
                onChange={(event) => setRecovery(event.target.value)}
              />
              <Button type="submit" className="self-start" busy={busy} busyText="One moment…">
                Open my account
              </Button>
            </form>
          </section>
          <section aria-labelledby="no-code" className="flex flex-col items-start gap-3">
            <h2 id="no-code" className="text-lg font-semibold">
              No, or I lost my code
            </h2>
            <p>An account you already have stays closed and is not changed.</p>
            <Button onClick={() => !busy && go({ step: "new" })}>Start a new account</Button>
          </section>
        </>
      ) : null}

      {step.step === "new" ? (
        <form
          method="post"
          noValidate
          className="flex flex-col gap-4"
          onSubmit={submit(() => {
            if (!agreed) return setProblem({ code: "agreement_missing" });
            void send(
              "signin/finish",
              { choice: "new", noticeVersion: data.notice.version, agree: true },
              finished,
            );
          })}
        >
          <section
            aria-labelledby="notice"
            className="flex flex-col gap-3 rounded-lg border border-border p-4"
          >
            <h2 id="notice" className="text-lg font-semibold">
              {data.notice.title}
            </h2>
            {data.notice.draft ? (
              <p className="text-sm font-semibold text-warning">{data.notice.draft}</p>
            ) : null}
            {data.notice.sections.map((section) => (
              <div key={section.heading}>
                <h3 className="font-semibold">{section.heading}</h3>
                <p>{section.text}</p>
              </div>
            ))}
          </section>
          <div>
            <Check
              ref={agree}
              label={data.notice.agreement}
              checked={agreed}
              aria-invalid={problem?.code === "agreement_missing" || undefined}
              aria-describedby={problem?.code === "agreement_missing" ? "agree-error" : undefined}
              onChange={(event) => setAgreed(event.target.checked)}
            />
            {problem?.code === "agreement_missing" ? (
              <FieldError id="agree-error">Tick the box to create an account.</FieldError>
            ) : null}
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" kind="main" busy={busy} busyText="One moment…">
              Create account
            </Button>
            <Button onClick={() => !busy && go({ step: "choose" })}>Back</Button>
          </div>
        </form>
      ) : null}

      {step.step === "code" ? (
        <RecoveryCode code={step.code}>
          <Check
            label="I have saved it"
            checked={saved}
            onChange={(event) => setSaved(event.target.checked)}
          />
          <Button
            kind="main"
            className="self-start"
            disabled={!saved}
            onClick={() => openPage("/account")}
          >
            Go to my account
          </Button>
        </RecoveryCode>
      ) : null}

      {step.step === "waiting" ? (
        <>
          <p>
            This code belongs to an account with another number. To protect it, the change waits 48
            hours.
          </p>
          <p>
            Come back after <strong>{orderTime(step.opensAt)}</strong> (India) with the same number
            and code.
          </p>
        </>
      ) : null}

      {step.step === "waiting" || step.step === "choose" ? (
        <Button className="self-start" busy={busy} onClick={() => void restart()}>
          Use another number
        </Button>
      ) : null}

      {step.step === "stopped" ? (
        <>
          <p>{STOPPED[step.reason][1]}</p>
          {step.purpose === "sign_in" ? (
            <Button kind="main" className="self-start" busy={busy} onClick={() => void restart()}>
              Start again
            </Button>
          ) : (
            <Button
              kind="main"
              className="self-start"
              busy={busy}
              onClick={() => void send("signin/cancel", {}, () => openPage("/account"))}
            >
              Back to my account
            </Button>
          )}
        </>
      ) : null}
    </AccountFrame>
  );
}
