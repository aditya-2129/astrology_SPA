"use client";

/**
 * One way to send a change and to show what happened to it: no double sends, the same
 * idempotency key while the result is open, and the person's work is never thrown away.
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { adminFetch, newKey, type Method, type Problem } from "@/lib/admin-client";
import { codeText, waitText } from "@/lib/admin-text";
import { useOptionalConsole } from "./console";
import { Button, CodeField, Dialog, Notice } from "./ui";

export interface Request {
  readonly method: Method;
  readonly path: string;
  readonly body?: Record<string, unknown>;
  /** Adds `idempotencyKey`. */
  readonly keyed?: boolean;
}

interface Run<T> {
  readonly request: Request;
  readonly onSuccess: (data: T) => void;
  /** Return true when the screen shows this problem its own way. */
  readonly onProblem?: (problem: Problem) => boolean;
}

/** The result may still arrive, so a repeat must carry the same key. */
const SAME_KEY = ["unknown_outcome", "unavailable", "session_required", "offline"];

export function useAction() {
  const console = useOptionalConsole();
  const [running, setRunning] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  const busy = useRef(false);
  const key = useRef<string>(null);
  const last = useRef<Run<never>>(null);

  const run = useCallback(
    async <T,>(input: Run<T>): Promise<void> => {
      if (busy.current) return;
      busy.current = true;
      last.current = input as unknown as Run<never>;
      setRunning(true);
      setProblem(null);
      const { method, path, body, keyed } = input.request;
      if (keyed) key.current ??= newKey();
      const sent = keyed ? { ...body, idempotencyKey: key.current! } : body;
      try {
        for (;;) {
          const answer = await adminFetch<T>(method, path, sent);
          if (answer.ok) {
            key.current = null;
            input.onSuccess(answer.data);
            return;
          }
          if (answer.code === "session_required") {
            if (!console?.hasUnsaved()) {
              location.replace("/admin/sign-in?reason=expired");
              return;
            }
            if (await console.reauth()) continue;
          }
          if (!SAME_KEY.includes(answer.code)) key.current = null;
          if (!input.onProblem?.(answer)) setProblem(answer);
          return;
        }
      } finally {
        busy.current = false;
        setRunning(false);
      }
    },
    [console],
  );

  const retry = useCallback(() => {
    if (last.current) void run(last.current);
  }, [run]);
  const clear = useCallback(() => setProblem(null), []);

  return {
    run,
    retry,
    clear,
    running,
    problem,
    /** While the result is unknown, the content must not change under the same key. */
    locked: problem?.code === "unknown_outcome",
  };
}

export type Action = ReturnType<typeof useAction>;

export function ProblemNotice({
  action,
  title,
  body,
  children,
}: {
  action: Action;
  /** Screen-specific words for this problem. */
  title?: string | undefined;
  body?: ReactNode;
  children?: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const { problem, running, retry } = action;
  useEffect(() => {
    if (problem) ref.current?.focus();
  }, [problem]);
  if (!problem) return null;
  const known = codeText(problem.code);
  const words =
    problem.code === "throttled"
      ? `Too many attempts. Try again in ${waitText(problem.retryAfter)}.`
      : known.body;
  return (
    <Notice
      ref={ref}
      role="alert"
      type={problem.code === "stale" || problem.code === "unknown_outcome" ? "warning" : "error"}
      title={title ?? known.title}
      action={
        children ??
        (known.action === "reload" ? (
          <Button onClick={() => location.reload()}>Reload page</Button>
        ) : known.action ? (
          <Button busy={running} busyText="Checking…" onClick={retry}>
            {known.action === "check" ? "Check result" : "Try again"}
          </Button>
        ) : null)
      }
    >
      {body ?? words}
      {title === undefined && known.title === "Something went wrong" && problem.requestId ? (
        <span className="block text-sm">Reference: {problem.requestId}</span>
      ) : null}
    </Notice>
  );
}

/** A confirmation. It asks for a new code when the action needs one and the last is too old. */
export function ActionDialog<T>({
  title,
  children,
  confirm,
  danger,
  needsCode,
  recoveryCounts,
  extraCodeHint,
  ready = true,
  request,
  onSuccess,
  onProblem,
  onClose,
}: {
  title: string;
  children?: ReactNode;
  confirm: string;
  danger?: boolean;
  needsCode: boolean;
  /** A recovery code sign-in also counts for this action. */
  recoveryCounts?: boolean;
  extraCodeHint?: string;
  /** False while a choice in the dialog is still missing. */
  ready?: boolean;
  request: Request;
  onSuccess: (data: T) => void;
  onProblem?: (problem: Problem) => boolean;
  onClose: () => void;
}) {
  const console = useOptionalConsole();
  const action = useAction();
  const me = console?.me;
  const [fresh] = useState(
    () =>
      Boolean(me?.freshUntil && Date.parse(me.freshUntil) > Date.now() + 5000) &&
      (me?.via !== "recovery" || recoveryCounts === true),
  );
  const [code, setCode] = useState("");
  const [codeError, setCodeError] = useState<string>();
  const [checking, setChecking] = useState(false);
  const askCode = needsCode && (!fresh || action.problem?.code === "fresh_auth_required");
  const [asked, setAsked] = useState(needsCode && !fresh);
  if (askCode && !asked) setAsked(true);
  const busy = action.running || checking;

  const send = () =>
    action.run<T>({
      request,
      onSuccess,
      ...(onProblem ? { onProblem } : {}),
    });

  const submit = async () => {
    if (busy || !ready) return;
    if (action.problem?.code === "unknown_outcome") return action.retry();
    if (asked) {
      if (!/^\d{6}$/.test(code)) return setCodeError("Enter all 6 digits.");
      setCodeError(undefined);
      setChecking(true);
      const answer = await adminFetch<{ freshUntil: string }>("POST", "session/confirm", { code });
      setChecking(false);
      setCode("");
      if (!answer.ok) {
        if (answer.code === "session_required") {
          return location.replace("/admin/sign-in?reason=expired");
        }
        return setCodeError(
          answer.code === "code_invalid"
            ? "That code is not correct. Nothing has been changed. Enter a new code."
            : answer.code === "throttled"
              ? `Too many wrong codes. Try again in ${waitText(answer.retryAfter)}.`
              : "The code could not be checked. Nothing has been changed. Try again.",
        );
      }
      console?.setFreshUntil(answer.data.freshUntil);
    }
    await send();
  };

  return (
    <Dialog
      title={title}
      busy={busy}
      onClose={onClose}
      buttons={
        <>
          <Button
            kind={danger ? "danger" : "main"}
            type="submit"
            busy={busy}
            busyText="Working. Please wait."
            aria-disabled={!ready || undefined}
            onClick={() => void submit()}
          >
            {action.problem?.code === "unknown_outcome" ? "Check result" : confirm}
          </Button>
          {ready ? null : <span className="self-center text-sm">Tick the box first</span>}
          <Button onClick={() => !busy && onClose()}>Cancel</Button>
        </>
      }
    >
      {children}
      {asked ? (
        <CodeField
          data-first
          label="6-digit code from your authenticator app"
          hint={`You need a new code for this. It then covers the next 10 minutes.${extraCodeHint ? ` ${extraCodeHint}` : ""}`}
          value={code}
          onValue={setCode}
          error={codeError}
          disabled={busy}
        />
      ) : null}
      {action.problem && action.problem.code !== "fresh_auth_required" ? (
        <ProblemNotice action={action}>
          {action.problem.code === "unknown_outcome" ? <></> : undefined}
        </ProblemNotice>
      ) : null}
    </Dialog>
  );
}
