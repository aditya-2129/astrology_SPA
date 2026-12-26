"use client";

/**
 * Finds a town in our list. Nothing is searched while typing, and nothing is chosen for the
 * customer, not even a single match: many towns share a name.
 */
import { useRef, useState } from "react";
import type { PlacesResult, TownMatch } from "@arthaveda/checkout/contract";
import { Rich, useSite } from "@/components/site/texts";
import { Button } from "@/components/ui/button";
import { Check, FieldError, inputClass } from "@/components/ui/field";
import { orderFetch, type OrderProblem } from "@/lib/checkout-client";
import { fill } from "@/lib/fill";
import { orderProblem } from "@/lib/page-text";

type Outcome = null | "short" | number | OrderProblem;

export function TownField({
  id,
  town,
  ready,
  error,
  onChoose,
}: {
  id: string;
  town: TownMatch | null;
  ready: boolean;
  error: string | undefined;
  onChoose: (town: TownMatch | null) => void;
}) {
  const { t } = useSite();
  const [text, setText] = useState(town?.label ?? "");
  const [towns, setTowns] = useState<readonly TownMatch[]>(town ? [town] : []);
  /** What happened, not its words, so that it follows a change of language. */
  const [outcome, setOutcome] = useState<Outcome>(null);
  const [busy, setBusy] = useState(false);
  /** Only the answer to the newest search counts. */
  const search = useRef(0);

  async function find() {
    if (busy || !ready) return;
    const query = text.trim();
    onChoose(null);
    setTowns([]);
    if (query.length < 2) return setOutcome("short");
    const number = (search.current += 1);
    setBusy(true);
    setOutcome(null);
    const answer = await orderFetch<PlacesResult>("checkout/places", { query });
    setBusy(false);
    if (number !== search.current) return;
    if (!answer.ok) {
      const code = answer.code === "unknown_outcome" ? "unavailable" : answer.code;
      return setOutcome({ ...answer, code });
    }
    setTowns(answer.data.towns);
    setOutcome(answer.data.towns.length);
  }
  const message =
    outcome === null
      ? ""
      : outcome === "short"
        ? t.town.tooShort
        : typeof outcome === "object"
          ? orderProblem(t, outcome, "open").join(". ")
          : outcome === 0
            ? t.town.none
            : outcome === 1
              ? t.town.foundOne
              : fill(t.town.found, { n: outcome });

  const described = [`${id}-hint`, error && `${id}-error`].filter(Boolean).join(" ");
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <label htmlFor={id} className="font-semibold">
        {t.town.label}
      </label>
      <div className="flex flex-col gap-2 sm:flex-row">
        <input
          id={id}
          autoComplete="off"
          enterKeyHint="search"
          maxLength={80}
          readOnly={!ready}
          value={text}
          aria-invalid={error ? true : undefined}
          aria-describedby={described}
          onChange={(event) => {
            // The old matches belong to the old text.
            search.current += 1;
            setText(event.target.value);
            setTowns([]);
            setOutcome(null);
            onChoose(null);
          }}
          onKeyDown={(event) => {
            // Enter looks for the town here and does not send the form.
            if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
            event.preventDefault();
            void find();
          }}
          className={inputClass(error)}
        />
        <Button
          className="shrink-0"
          disabled={!ready}
          busy={busy}
          busyText={t.town.finding}
          onClick={() => void find()}
        >
          {t.town.find}
        </Button>
      </div>
      <p id={`${id}-hint`} className="type-small text-muted-foreground">
        {t.town.hint}
      </p>
      {error ? <FieldError id={`${id}-error`}>{error}</FieldError> : null}
      <p role="status" className="empty:hidden">
        {message}
      </p>
      {towns.length > 0 ? (
        <fieldset className="mt-1 flex min-w-0 flex-col rounded-lg border border-border px-3 pb-2">
          <legend className="px-1 font-semibold">{t.town.choose}</legend>
          {towns.map((match) => (
            <Check
              key={match.id}
              type="radio"
              name="town"
              label={match.label}
              disabled={!ready}
              checked={town?.id === match.id}
              onChange={() => onChoose(match)}
            />
          ))}
          <p className="type-small text-muted-foreground">
            <Rich
              text={t.town.source}
              values={{
                link: (
                  <a
                    href="https://www.geonames.org/"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="underline underline-offset-4"
                  >
                    GeoNames
                  </a>
                ),
              }}
            />
          </p>
        </fieldset>
      ) : null}
    </div>
  );
}
