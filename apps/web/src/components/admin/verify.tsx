"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { adminFetch, type Problem } from "@/lib/admin-client";
import { waitText } from "@/lib/admin-text";
import { PageTitle, signOut } from "./frame";
import { useReady } from "./sign-in";
import { Button, CodeField, Field, Notice } from "./ui";

/** Words for a refused code. Null means leave the sign-in pages. */
export function codeProblem(problem: Problem, kind: "totp" | "recovery"): string | null {
  switch (problem.code) {
    case "session_required":
      return null;
    case "code_invalid":
      return kind === "totp"
        ? "That code is not correct. Wait for a new code in the app, then enter it. After 5 wrong codes you need to sign in again."
        : "That recovery code is not correct or has already been used. Try another one.";
    case "duplicate_code":
      return "That code has already been used. Wait for the next one, up to 30 seconds.";
    case "throttled":
      return `Too many wrong codes. Try again in ${waitText(problem.retryAfter)}.`;
    case "offline":
      return "You are offline. Connect to the internet first.";
    default:
      return "We couldn't finish this step. Try again.";
  }
}

export const restart = () => location.replace("/admin/sign-in?reason=restart");

export function Verify({ next }: { next: string }) {
  const ready = useReady();
  const [mode, setMode] = useState<"totp" | "recovery">("totp");
  const [code, setCode] = useState("");
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [closed, setClosed] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  const title = useRef<HTMLDivElement>(null);
  const switched = useRef(false);
  const failures = useRef(0);
  const [failed, setFailed] = useState(0);
  useEffect(() => {
    if (switched.current) title.current?.focus();
  }, [mode]);
  useEffect(() => {
    if (failed) field.current?.focus();
  }, [failed]);

  const fail = (message: string) => {
    setError(message);
    setCode("");
    setFailed((failures.current += 1));
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    const value = code.trim();
    if (mode === "totp" && !/^\d{6}$/.test(value)) return fail("Enter all 6 digits.");
    if (mode === "recovery" && !value) return fail("Enter a recovery code.");
    setBusy(true);
    setError(undefined);
    const answer = await adminFetch("POST", "session/verify", { factor: mode, code: value });
    if (answer.ok) return location.assign(next);
    setBusy(false);
    if (answer.code === "enrolment_closed") return setClosed(true);
    // A recovery code in the wrong shape is simply a wrong one.
    const problem =
      mode === "recovery" && answer.code === "invalid_request" ? { code: "code_invalid" } : answer;
    const message = codeProblem(problem, mode);
    if (message === null) return restart();
    fail(message);
  };

  const change = () => {
    switched.current = true;
    setMode((now) => (now === "totp" ? "recovery" : "totp"));
    setCode("");
    setError(undefined);
  };

  if (closed) return <SetupClosed />;

  return (
    <>
      <div ref={title} tabIndex={-1}>
        <PageTitle error={Boolean(error)}>
          {mode === "totp" ? "Enter your code" : "Use a recovery code"}
        </PageTitle>
      </div>
      <p>
        {mode === "totp"
          ? "Open your authenticator app and enter the 6-digit code for ArthaVeda."
          : "Enter one of the codes you saved when you set up your authenticator app. Each code works once."}
      </p>
      <form method="post" noValidate onSubmit={submit} className="flex flex-col gap-4">
        {mode === "totp" ? (
          <CodeField
            key="totp"
            ref={field}
            readOnly={!ready}
            value={code}
            onValue={setCode}
            error={error}
          />
        ) : (
          <Field
            key="recovery"
            ref={field}
            label="Recovery code"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            value={code}
            onChange={(e) => setCode(e.target.value)}
            error={error}
          />
        )}
        <Button type="submit" kind="main" disabled={!ready} busy={busy} busyText="Checking…">
          Continue
        </Button>
      </form>
      <Button kind="link" onClick={change}>
        {mode === "totp" ? "Use a recovery code instead" : "Use my authenticator app instead"}
      </Button>
      <Button
        kind="link"
        onClick={async () => {
          if (!(await signOut())) setError("We couldn't reach the server. Try again.");
        }}
      >
        Cancel and sign out
      </Button>
    </>
  );
}

export function SetupClosed() {
  const [failed, setFailed] = useState(false);
  return (
    <>
      <PageTitle>Setup is not open</PageTitle>
      <p>
        Your password is correct, but setting up an authenticator app is closed for this account. It
        stays open for 60 minutes at a time. Ask the owner of this website to open it again.
      </p>
      {failed ? (
        <Notice type="error" role="alert" title="We couldn't reach the server">
          You may still be signed in on this device. Try again before you leave it.
        </Notice>
      ) : null}
      <Button kind="main" onClick={async () => setFailed(!(await signOut()))}>
        Sign out
      </Button>
    </>
  );
}
