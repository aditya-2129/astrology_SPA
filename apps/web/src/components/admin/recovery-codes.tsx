"use client";

/** Recovery codes are shown once, from memory, and are never written anywhere. */
import { useCallback, useEffect, useRef, useState } from "react";
import { adminFetch } from "@/lib/admin-client";
import { dropHandover, peekHandover } from "@/lib/admin-memory";
import { ActionDialog } from "./action";
import { PageTitle } from "./frame";
import { Button, Check, FieldError, Notice } from "./ui";

type Codes = { codes: readonly string[] };
type State = "loading" | "shown" | "gone" | "failed" | "unknown";

export function RecoveryCodes() {
  const [handover] = useState(peekHandover);
  const [codes, setCodes] = useState<readonly string[]>(handover?.codes ?? []);
  const [state, setState] = useState<State>(
    handover?.codes ? "shown" : handover?.enrolment ? "loading" : "gone",
  );
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState("");
  const [again, setAgain] = useState(false);
  const box = useRef<HTMLInputElement>(null);
  const asked = useRef(false);

  const create = useCallback(async () => {
    setState("loading");
    const answer = await adminFetch<Codes>("POST", "recovery-codes", {});
    if (answer.ok) {
      setCodes(answer.data.codes);
      return setState("shown");
    }
    if (answer.code === "session_required") {
      return location.replace("/admin/sign-in?reason=expired");
    }
    if (answer.code === "fresh_auth_required") return setState("gone");
    setState(answer.code === "unknown_outcome" ? "unknown" : "failed");
  }, []);

  useEffect(() => {
    dropHandover();
    if (handover?.enrolment && !asked.current) {
      asked.current = true;
      void Promise.resolve().then(create);
    }
  }, [handover, create]);

  // Leaving while the codes are on screen asks first.
  useEffect(() => {
    if (state !== "shown") return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    addEventListener("beforeunload", warn);
    return () => removeEventListener("beforeunload", warn);
  }, [state]);

  // A full load, so nothing about the codes stays in memory.
  // eslint-disable-next-line @next/next/no-location-assign-relative-destination
  const overview = () => location.assign("/admin");
  const finish = () => {
    if (!saved) {
      setError("Tick the box once you have saved the codes.");
      return box.current?.focus();
    }
    setState("gone");
    setCodes([]);
    // After the warning is detached.
    setTimeout(overview);
  };

  return (
    <>
      {handover?.enrolment ? (
        <p className="-mb-3 text-sm text-muted-foreground">Step 4 of 4</p>
      ) : null}
      <PageTitle>Save your recovery codes</PageTitle>
      <p>If you lose your phone, one of these codes lets you sign in. Each code works once.</p>

      {state === "loading" ? (
        <div role="status" className="h-32 rounded-lg bg-surface">
          <span className="sr-only">Loading</span>
        </div>
      ) : null}

      {state === "shown" ? (
        <>
          <Notice type="warning" title="You will not see these codes again">
            Write them down, or save them in a password manager.
          </Notice>
          <ol className="grid grid-cols-[repeat(auto-fit,minmax(11rem,1fr))] gap-x-4 gap-y-1 rounded-lg bg-surface p-3 text-lg font-semibold tabular-nums md:text-xl">
            {codes.map((code) => (
              <li key={code} className="wrap-anywhere">
                {code}
              </li>
            ))}
          </ol>
          <Button
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(codes.join("\n"));
                setCopied("Copied");
              } catch {
                setCopied("Couldn't copy. Select the codes and copy them yourself.");
              }
            }}
          >
            Copy all codes
          </Button>
          <p role="status" className="text-sm">
            {copied}
          </p>
          <div>
            <Check
              ref={box}
              label="I have saved these codes somewhere safe"
              checked={saved}
              onChange={(e) => {
                setSaved(e.target.checked);
                setError("");
              }}
              aria-describedby={error ? "saved-error" : undefined}
            />
            {error ? <FieldError id="saved-error">{error}</FieldError> : null}
          </div>
          <Button kind="main" onClick={finish}>
            Continue to overview
          </Button>
        </>
      ) : null}

      {state === "gone" || state === "unknown" ? (
        <>
          {state === "gone" ? (
            <Notice type="warning" title="These codes can't be shown again">
              If you did not save them, create new ones. The old ones stop working.
            </Notice>
          ) : (
            <Notice
              type="warning"
              role="alert"
              title="Codes may have been created, but we could not show them."
            >
              Create new ones. Any earlier codes stop working.
            </Notice>
          )}
          <Button kind="main" onClick={() => setAgain(true)}>
            Create new codes
          </Button>
          <Button onClick={overview}>Continue to overview</Button>
        </>
      ) : null}

      {state === "failed" ? (
        <>
          <Notice type="error" role="alert" title="The recovery codes could not be created">
            Your sign-in is set up, but the recovery codes could not be created. If you had codes
            before, they may still work until you create new ones. Try again now, or later on My
            account.
          </Notice>
          <Button kind="main" onClick={() => void create()}>
            Try again
          </Button>
          <Button onClick={overview}>Continue to overview</Button>
        </>
      ) : null}

      {again ? (
        <ActionDialog<Codes>
          title="Replace your recovery codes?"
          confirm="Create new codes"
          needsCode
          extraCodeHint="No phone? Sign out, then sign in with a recovery code and come straight back here."
          request={{ method: "POST", path: "recovery-codes", body: {} }}
          onClose={() => setAgain(false)}
          onSuccess={(data) => {
            setAgain(false);
            setSaved(false);
            setCodes(data.codes);
            setState("shown");
          }}
        >
          <p>
            Your current codes stop working straight away. Have a place ready to save the new ones.
          </p>
        </ActionDialog>
      ) : null}
    </>
  );
}
