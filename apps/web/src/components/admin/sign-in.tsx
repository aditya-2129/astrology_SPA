"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import type { SignInNext } from "@arthaveda/admin/contract";
import { adminFetch, type Problem } from "@/lib/admin-client";
import { waitText } from "@/lib/admin-text";
import { PageTitle } from "./frame";
import { Button, Check, Field, Notice } from "./ui";

export type SignInReason = "signed-out" | "expired" | "restart" | "replace" | null;

const REASONS = {
  "signed-out": [
    "You are signed out",
    "Close this browser window if other people use this device.",
  ],
  expired: [
    "Sign in again",
    "Your session has ended. This happens after 30 minutes without activity, or 8 hours in total.",
  ],
  restart: ["Sign in again", "The sign-in ran out of time, or there were too many wrong codes."],
  replace: ["Authenticator app removed", "Sign in again to set up the new one within 60 minutes."],
} as const;

/**
 * True once the page can handle the form itself. Before that nothing may be submitted, and fields
 * are read-only: anything typed earlier would be wiped when the page takes over.
 */
export function useReady() {
  const [ready, setReady] = useState(false);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => setReady(true), []);
  return ready;
}

export function SignIn({ reason, next }: { reason: SignInReason; next: string }) {
  const ready = useReady();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [missing, setMissing] = useState<{ email?: string; password?: string }>({});
  const [problem, setProblem] = useState<Problem | null>(null);
  const notice = useRef<HTMLDivElement>(null);
  const emailRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (problem) notice.current?.focus();
  }, [problem]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    const empty = {
      ...(email.trim() ? {} : { email: "Enter your email." }),
      ...(password ? {} : { password: "Enter your password." }),
    };
    setMissing(empty);
    if (empty.email) return emailRef.current?.focus();
    if (empty.password) return passwordRef.current?.focus();
    setBusy(true);
    setProblem(null);
    const answer = await adminFetch<{ next: SignInNext }>("POST", "session", {
      email: email.trim(),
      password,
    });
    if (answer.ok) {
      setPassword("");
      const query = next === "/admin" ? "" : `?next=${encodeURIComponent(next)}`;
      location.assign(answer.data.next === "enrol" ? "/admin/enrol" : `/admin/verify${query}`);
      return;
    }
    setBusy(false);
    setPassword("");
    setProblem(answer);
  };

  const words = (code: string): [string, string] =>
    code === "signin_failed" || code === "invalid_request"
      ? ["Email or password is not correct, or this account can't use the admin area.", ""]
      : code === "throttled"
        ? ["Too many attempts", `Try again in ${waitText(problem?.retryAfter)}.`]
        : code === "offline"
          ? ["You are offline", "Connect to the internet first."]
          : [
              "Sign-in is not working right now",
              "Nothing is wrong with your account. Try again in a few minutes.",
            ];

  return (
    <>
      <PageTitle error={problem !== null}>Sign in</PageTitle>
      {problem ? (
        <Notice ref={notice} type="error" role="alert" title={words(problem.code)[0]}>
          {words(problem.code)[1] || null}
        </Notice>
      ) : reason ? (
        <Notice title={REASONS[reason][0]}>{REASONS[reason][1]}</Notice>
      ) : null}
      <form method="post" noValidate onSubmit={submit} className="flex flex-col gap-4">
        <Field
          ref={emailRef}
          label="Email"
          type="email"
          autoComplete="username"
          readOnly={!ready}
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          error={missing.email}
        />
        <Field
          ref={passwordRef}
          label="Password"
          type={show ? "text" : "password"}
          autoComplete="current-password"
          readOnly={!ready}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          error={missing.password}
        />
        <Check label="Show password" checked={show} onChange={(e) => setShow(e.target.checked)} />
        <Button type="submit" kind="main" disabled={!ready} busy={busy} busyText="Signing in…">
          Sign in
        </Button>
      </form>
      <p className="text-sm text-muted-foreground">
        Forgot your password or lost your phone? Ask the owner of this website.
      </p>
    </>
  );
}
