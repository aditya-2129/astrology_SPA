"use client";

/** First setup of the authenticator app. The key lives in this page's memory only. */
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { adminFetch } from "@/lib/admin-client";
import { handOver } from "@/lib/admin-memory";
import { PageTitle } from "./frame";
import { useReady } from "./sign-in";
import { Button, CodeField, Notice, buttonClass } from "./ui";
import { SetupClosed, codeProblem, restart } from "./verify";

const UNSURE =
  "We couldn't finish this step. Try again. If the app shows two ArthaVeda entries, keep the newest one.";

export function Enrol() {
  const ready = useReady();
  const router = useRouter();
  const [step, setStep] = useState<"start" | "key" | "next" | "closed">("start");
  const [setup, setSetup] = useState<{ setupKey: string; uri: string } | null>(null);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string>();
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState<"yes" | "failed" | null>(null);
  const [interrupted, setInterrupted] = useState(false);
  const [failures, setFailures] = useState(0);
  const field = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const entry = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setInterrupted(entry?.type === "reload");
  }, []);
  useEffect(() => {
    if (failures) field.current?.focus();
  }, [failures]);
  useEffect(() => {
    if (copied !== "yes") return;
    const timer = setTimeout(() => setCopied(null), 3000);
    return () => clearTimeout(timer);
  }, [copied]);

  const fail = (message: string) => {
    setError(message);
    setCode("");
    setFailures((n) => n + 1);
  };

  const start = async () => {
    setBusy(true);
    setProblem(undefined);
    const answer = await adminFetch<{ setupKey: string; uri: string }>(
      "POST",
      "enrolment/start",
      {},
    );
    setBusy(false);
    if (answer.ok) {
      setSetup(answer.data);
      return setStep("key");
    }
    if (answer.code === "session_required") return restart();
    if (answer.code === "enrolment_closed") return setStep("closed");
    setProblem(UNSURE);
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    if (!/^\d{6}$/.test(code)) return fail("Enter all 6 digits.");
    setBusy(true);
    setError(undefined);
    setProblem(undefined);
    const answer =
      step === "key"
        ? await adminFetch("POST", "enrolment/confirm", { code })
        : await adminFetch("POST", "session/verify", { factor: "totp", code });
    if (answer.ok && step === "next") {
      handOver({ enrolment: true });
      return router.replace("/admin/recovery-codes");
    }
    setBusy(false);
    if (answer.ok) {
      setSetup(null);
      setCode("");
      return setStep("next");
    }
    if (answer.code === "session_required") return restart();
    if (answer.code === "enrolment_closed") return setStep("closed");
    if (answer.code === "duplicate_code" || (answer.code === "code_invalid" && step === "next")) {
      return fail(
        "That is the code you already used, or it is not correct. Wait for the next one, up to 30 seconds.",
      );
    }
    if (["code_invalid", "throttled", "offline"].includes(answer.code)) {
      return fail(codeProblem(answer, "totp")!);
    }
    setCode("");
    setProblem(UNSURE);
  };

  if (step === "closed") return <SetupClosed />;

  const groups = setup?.setupKey.match(/.{1,4}/g) ?? [];

  return (
    <>
      <p className="-mb-3 text-sm text-muted-foreground">Step {step === "next" ? 3 : 1} of 4</p>
      <PageTitle key={step === "next" ? "next" : "setup"} error={Boolean(error)}>
        {step === "next" ? "Now enter the next code" : "Set up your authenticator app"}
      </PageTitle>
      {problem ? <Notice type="error" role="alert" title={problem} /> : null}

      {step === "start" ? (
        <>
          <p>
            You need an authenticator app on your phone. It creates a new 6-digit code every 30
            seconds.
          </p>
          {interrupted ? (
            <Notice type="warning" title="Setup was interrupted.">
              You will get a new key. Delete any older ArthaVeda entry from your app first.
            </Notice>
          ) : null}
          <Button kind="main" disabled={!ready} busy={busy} onClick={() => void start()}>
            Show my setup key
          </Button>
        </>
      ) : null}

      {step === "key" && setup ? (
        <>
          <section aria-labelledby="setup-key" className="flex flex-col gap-2">
            <h2 id="setup-key" className="text-lg font-semibold">
              Setup key
            </h2>
            <p className="flex flex-wrap gap-x-3 rounded-lg bg-surface p-3 text-xl font-semibold tabular-nums">
              {groups.map((group, i) => (
                <span key={i}>{group} </span>
              ))}
            </p>
            <p className="text-sm text-muted-foreground">
              In the app, add an account and choose to type a key. Pick “time based” if it asks.
            </p>
            <Button
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(setup.setupKey);
                  setCopied("yes");
                } catch {
                  setCopied("failed");
                }
              }}
            >
              {copied === "yes" ? "Copied" : "Copy key"}
            </Button>
            <p role="status" className="text-sm">
              {copied === "failed" ? "Couldn't copy. Select the key and copy it yourself." : ""}
              {copied === "yes" ? <span className="sr-only">Copied</span> : null}
            </p>
            <a href={setup.uri} className={buttonClass()}>
              Open in authenticator app
            </a>
            <p className="text-sm text-muted-foreground">
              Use this only if the app is on this device.
            </p>
            <p className="font-semibold">
              Keep this key private. Anyone who has it can create your codes.
            </p>
          </section>
          <p className="-mb-3 text-sm text-muted-foreground">Step 2 of 4</p>
          <h2 className="text-lg font-semibold">Enter the first code</h2>
        </>
      ) : null}

      {step === "next" ? (
        <p>
          The app is connected. Wait until it shows a new code, then enter that one. The code you
          just used won&apos;t work again.
        </p>
      ) : null}

      {step === "key" || step === "next" ? (
        <form method="post" noValidate onSubmit={submit} className="flex flex-col gap-4">
          <CodeField
            ref={field}
            label={step === "key" ? "6-digit code from the app" : "New 6-digit code"}
            value={code}
            onValue={setCode}
            error={error}
          />
          <Button type="submit" kind="main" busy={busy} busyText="Checking…">
            {step === "key" ? "Continue" : "Finish setup"}
          </Button>
        </form>
      ) : null}
    </>
  );
}
