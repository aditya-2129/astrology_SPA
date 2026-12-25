"use client";

/**
 * Finds a town in our list. Nothing is searched while typing, and nothing is chosen for the
 * customer, not even a single match: many towns share a name.
 */
import { useRef, useState } from "react";
import type { PlacesResult, TownMatch } from "@arthaveda/checkout/contract";
import { Button, Check, FieldError, inputClass } from "@/components/admin/ui";
import { orderFetch } from "@/lib/checkout-client";
import { problemText } from "@/lib/checkout-text";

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
  const [text, setText] = useState(town?.label ?? "");
  const [towns, setTowns] = useState<readonly TownMatch[]>(town ? [town] : []);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  /** Only the answer to the newest search counts. */
  const search = useRef(0);

  async function find() {
    if (busy || !ready) return;
    const query = text.trim();
    onChoose(null);
    setTowns([]);
    if (query.length < 2) return setMessage("Type at least two letters.");
    const number = (search.current += 1);
    setBusy(true);
    setMessage("");
    const answer = await orderFetch<PlacesResult>("checkout/places", { query });
    setBusy(false);
    if (number !== search.current) return;
    if (!answer.ok) {
      const code = answer.code === "unknown_outcome" ? "unavailable" : answer.code;
      return setMessage(problemText({ ...answer, code }).join(". "));
    }
    const count = answer.data.towns.length;
    setTowns(answer.data.towns);
    setMessage(
      count === 0
        ? "We found no town with this name. Try another spelling or the nearest larger town."
        : `${count} ${count === 1 ? "place" : "places"} found. Choose the right one.`,
    );
  }

  const described = [`${id}-hint`, error && `${id}-error`].filter(Boolean).join(" ");
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <label htmlFor={id} className="font-semibold">
        Place of birth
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
            setMessage("");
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
          busyText="Looking…"
          onClick={() => void find()}
        >
          Find town
        </Button>
      </div>
      <p id={`${id}-hint`} className="text-sm text-muted-foreground">
        Town or city, for example Nashik.
      </p>
      {error ? <FieldError id={`${id}-error`}>{error}</FieldError> : null}
      <p role="status" className="empty:hidden">
        {message}
      </p>
      {towns.length > 0 ? (
        <fieldset className="mt-1 flex min-w-0 flex-col rounded-lg border border-border px-3 pb-2">
          <legend className="px-1 font-semibold">Choose the right place</legend>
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
          <p className="text-sm text-muted-foreground">
            Not here? Choose the nearest larger town. Town list:{" "}
            <a
              href="https://www.geonames.org/"
              target="_blank"
              rel="noopener noreferrer"
              className="underline underline-offset-4"
            >
              GeoNames
            </a>
            , CC BY 4.0, shortened by us.
          </p>
        </fieldset>
      ) : null}
    </div>
  );
}
