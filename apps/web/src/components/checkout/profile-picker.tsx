"use client";

/**
 * Optional picker for reusing the signed-in customer's own ("self") birth details from an eligible
 * linked completed order (Phase 15 section 3).
 *
 * - Never fetches on mount; the customer must explicitly press the button.
 * - Empty list, signed-out, unavailable or error states always leave manual entry usable.
 * - Returns an editable prefill copy only; never passes profile/order/account IDs to checkout.
 * - Clears state and aborts/discards late responses on unmount, clear, sign-out or account change.
 * - Contains no literal display strings; pass localised copy via `texts` (see tests/unit/page-text.test.ts).
 */
import { useEffect, useRef, useState } from "react";
import type {
  AccountErrorCode,
  AccountResponse,
  ProfileCorrection,
  ReusableProfileOption,
  ReusableProfilePrefill,
  ReusableProfilesList,
} from "@arthaveda/accounts/contract";
import { useSite } from "@/components/site/texts";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { fill } from "@/lib/fill";
import { longDate } from "@/lib/page-text";

export interface ProfilePickerTexts {
  readonly heading: string;
  readonly intro: string;
  readonly load: string;
  readonly loading: string;
  readonly hide: string;
  readonly choose: string;
  readonly applying: string;
  readonly clear: string;
  readonly empty: string;
  readonly signedOut: string;
  readonly unavailable: string;
  readonly busy: string;
  readonly offline: string;
  readonly expired: string;
  readonly applied: string;
  readonly optionLabel: string;
  readonly correctionsTitle: string;
  readonly corrections: Readonly<Record<ProfileCorrection, string>>;
}

type Status =
  | null
  | { readonly kind: "empty" }
  | { readonly kind: "signed_out" }
  | { readonly kind: "unavailable" }
  | { readonly kind: "busy" }
  | { readonly kind: "offline" }
  | { readonly kind: "expired" }
  | { readonly kind: "applied"; readonly needsCorrection: readonly ProfileCorrection[] };

const TIMEOUT_MS = 20_000;

async function fetchProfileApi<T>(
  path: string,
  signal: AbortSignal,
  body?: object,
): Promise<
  | { readonly ok: true; readonly data: T }
  | { readonly ok: false; readonly code: AccountErrorCode | "offline" | "aborted" }
> {
  if (!navigator.onLine) return { ok: false, code: "offline" };
  const timeout = AbortSignal.timeout(TIMEOUT_MS);
  const combined = AbortSignal.any([signal, timeout]);
  try {
    const response = await fetch(`/api/${path}`, {
      method: body ? "POST" : "GET",
      cache: "no-store",
      credentials: "same-origin",
      signal: combined,
      ...(body
        ? {
            headers: { "content-type": "application/json", "x-arthaveda-account": "1" },
            body: JSON.stringify(body),
          }
        : {}),
    });
    const answer = (await response.json()) as AccountResponse<T>;
    if (answer.ok) return { ok: true, data: answer.data };
    return { ok: false, code: answer.code };
  } catch {
    if (signal.aborted) return { ok: false, code: "aborted" };
    return { ok: false, code: "unavailable" };
  }
}

export function ProfilePicker({
  productSlug,
  texts,
  disabled = false,
  sessionKey,
  onSelect,
  onClear,
}: {
  /** Active product slug so the server checks supported time options for this form. */
  readonly productSlug: string;
  readonly texts: ProfilePickerTexts;
  readonly disabled?: boolean;
  /** Change this value on sign-out or account switch to clear options and discard late responses. */
  readonly sessionKey?: string;
  readonly onSelect: (prefill: ReusableProfilePrefill) => void;
  readonly onClear?: () => void;
}) {
  const { t } = useSite();
  const [options, setOptions] = useState<readonly ReusableProfileOption[] | null>(null);
  const [busy, setBusy] = useState<"list" | string | null>(null);
  const [status, setStatus] = useState<Status>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [seenSession, setSeenSession] = useState(sessionKey);
  const requestRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  const onClearRef = useRef(onClear);
  const prevSessionRef = useRef(sessionKey);

  useEffect(() => {
    onClearRef.current = onClear;
  }, [onClear]);

  const cancelInFlight = () => {
    requestRef.current += 1;
    abortRef.current?.abort();
    abortRef.current = null;
  };

  if (seenSession !== sessionKey) {
    setSeenSession(sessionKey);
    setOptions(null);
    setBusy(null);
    setStatus(null);
    setSelected(null);
  }

  useEffect(() => {
    if (prevSessionRef.current !== sessionKey) {
      prevSessionRef.current = sessionKey;
      onClearRef.current?.();
    }
    return () => {
      requestRef.current += 1;
      abortRef.current?.abort();
      abortRef.current = null;
    };
  }, [sessionKey]);

  const startRequest = () => {
    cancelInFlight();
    const controller = new AbortController();
    abortRef.current = controller;
    return { id: requestRef.current, signal: controller.signal };
  };

  async function load() {
    if (disabled || busy !== null) return;
    const { id, signal } = startRequest();
    setBusy("list");
    setStatus(null);
    const answer = await fetchProfileApi<ReusableProfilesList>("account/profiles", signal);
    if (id !== requestRef.current) return;
    setBusy(null);
    if (!answer.ok) {
      if (answer.code === "aborted") return;
      setOptions(null);
      if (answer.code === "signed_out") {
        setSelected(null);
        onClear?.();
        return setStatus({ kind: "signed_out" });
      }
      if (answer.code === "busy") return setStatus({ kind: "busy" });
      if (answer.code === "offline") return setStatus({ kind: "offline" });
      return setStatus({ kind: "unavailable" });
    }
    setOptions(answer.data.profiles);
    if (answer.data.profiles.length === 0) setStatus({ kind: "empty" });
  }

  async function choose(option: ReusableProfileOption) {
    if (disabled || busy !== null) return;
    const { id, signal } = startRequest();
    setBusy(option.selection);
    setStatus(null);
    const answer = await fetchProfileApi<ReusableProfilePrefill>(
      "account/profiles/select",
      signal,
      { selection: option.selection, product: productSlug },
    );
    if (id !== requestRef.current) return;
    setBusy(null);
    if (!answer.ok) {
      if (answer.code === "aborted") return;
      if (answer.code === "signed_out") {
        if (selected) onClear?.();
        setOptions(null);
        setSelected(null);
        return setStatus({ kind: "signed_out" });
      }
      if (answer.code === "busy") return setStatus({ kind: "busy" });
      if (answer.code === "offline") return setStatus({ kind: "offline" });
      if (answer.code === "profile_unavailable") {
        setOptions((old) => old?.filter((item) => item.selection !== option.selection) ?? null);
        if (selected === option.selection) {
          setSelected(null);
          onClear?.();
        }
        return setStatus({ kind: "expired" });
      }
      return setStatus({ kind: "unavailable" });
    }
    setSelected(option.selection);
    setStatus({ kind: "applied", needsCorrection: answer.data.needsCorrection });
    onSelect(answer.data);
  }

  function clear() {
    cancelInFlight();
    setBusy(null);
    setSelected(null);
    setStatus(null);
    onClear?.();
  }

  function hide() {
    cancelInFlight();
    setBusy(null);
    setOptions(null);
    setStatus(null);
  }

  const statusMessage =
    status === null || status.kind === "applied"
      ? ""
      : texts[status.kind === "signed_out" ? "signedOut" : status.kind];

  return (
    <section
      aria-labelledby="profile-picker-heading"
      className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-4"
    >
      <div className="flex flex-col gap-1">
        <h2 id="profile-picker-heading" className="type-sub">
          {texts.heading}
        </h2>
        <p className="type-small text-muted-foreground">{texts.intro}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button
          disabled={disabled}
          busy={busy === "list"}
          busyText={texts.loading}
          onClick={() => void load()}
        >
          {texts.load}
        </Button>
        {options !== null ? (
          <Button disabled={disabled} onClick={hide}>
            {texts.hide}
          </Button>
        ) : null}
        {selected !== null ? (
          <Button disabled={disabled} onClick={clear}>
            {texts.clear}
          </Button>
        ) : null}
      </div>
      {statusMessage ? (
        <p role="status" className="type-small text-muted-foreground">
          {statusMessage}
        </p>
      ) : null}
      {status?.kind === "applied" && status.needsCorrection.length === 0 ? (
        <p role="status" className="type-small font-semibold text-success">
          {texts.applied}
        </p>
      ) : null}
      {status?.kind === "applied" && status.needsCorrection.length > 0 ? (
        <Notice type="warning" role="status" title={texts.correctionsTitle}>
          <ul className="list-disc pl-5">
            {status.needsCorrection.map((field) => (
              <li key={field}>{texts.corrections[field]}</li>
            ))}
          </ul>
        </Notice>
      ) : null}
      {options && options.length > 0 ? (
        <ul className="flex flex-col gap-2">
          {options.map((option) => (
            <li
              key={option.selection}
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-background p-3"
            >
              <span className="min-w-0 font-semibold">
                {fill(texts.optionLabel, {
                  number: option.orderNumber,
                  date: longDate(t, option.placedAt.slice(0, 10)),
                })}
              </span>
              <Button
                disabled={disabled || (busy !== null && busy !== option.selection)}
                busy={busy === option.selection}
                busyText={texts.applying}
                onClick={() => void choose(option)}
              >
                {texts.choose}
              </Button>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
