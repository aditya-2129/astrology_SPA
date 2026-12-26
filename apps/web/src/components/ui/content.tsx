/** Parts that show something and change nothing. */
import type { ReactNode } from "react";
import { Check as Tick } from "lucide-react";
import { clsx } from "clsx";

/** Names and values, below each other on a phone. */
export function Facts({ rows }: { rows: readonly (readonly [string, ReactNode])[] }) {
  return (
    <dl className="border-t border-border">
      {rows.map(([name, value]) => (
        <div
          key={name}
          className="grid gap-x-4 border-b border-border py-2.5 sm:grid-cols-[14rem_1fr]"
        >
          <dt className="min-w-0 wrap-anywhere text-muted-foreground">{name}</dt>
          <dd className="min-w-0 font-semibold wrap-anywhere">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

const Diamond = ({ className, children }: { className?: string; children?: ReactNode }) => (
  <span aria-hidden className={clsx("grid shrink-0 place-items-center", className)}>
    <span className="col-start-1 row-start-1 size-[71%] rotate-45 border-2 border-current bg-background" />
    {children}
  </span>
);

/** Steps that really follow each other. */
export function Steps({
  steps,
}: {
  steps: readonly { readonly title: string; readonly text: string }[];
}) {
  return (
    <ol className="grid gap-6 lg:grid-cols-3 lg:gap-8">
      {steps.map(({ title, text }, at) => (
        <li key={title} className="flex gap-4">
          <Diamond className="size-11 text-primary">
            <span className="relative col-start-1 row-start-1 font-semibold">{at + 1}</span>
          </Diamond>
          <div className="min-w-0">
            <h3 className="type-sub">{title}</h3>
            <p>{text}</p>
          </div>
        </li>
      ))}
    </ol>
  );
}

export interface ProgressStep {
  readonly title: string;
  /** Only the present step explains itself. */
  readonly text?: string;
  readonly state: "done" | "now" | "next";
}
/** Where an order stands. It shows only what the server knows, and never a time. */
export function Progress({
  label,
  steps,
  words,
}: {
  label: string;
  steps: readonly ProgressStep[];
  /** Read out before each step, because the shape alone cannot be heard. */
  words: Readonly<Record<ProgressStep["state"], string>>;
}) {
  return (
    <ol aria-label={label} className="flex flex-col">
      {steps.map(({ title, text, state }, index) => {
        const isLast = index === steps.length - 1;
        return (
          <li
            key={title}
            aria-current={state === "now" ? "step" : undefined}
            className={clsx("relative flex gap-4", !isLast && "pb-6")}
          >
            {isLast ? null : (
              <span
                aria-hidden
                className={clsx(
                  "absolute top-7 bottom-0 left-[0.8125rem] w-0.5",
                  state === "done" ? "bg-primary" : "bg-border",
                )}
              />
            )}
            <span
              aria-hidden
              className="relative mt-0.5 grid size-7 shrink-0 place-items-center text-primary"
            >
              <span
                className={clsx(
                  "col-start-1 row-start-1 size-4.5 rotate-45 border-2",
                  state === "done" && "border-primary bg-primary",
                  state === "now" && "border-primary bg-chosen outline-4 outline-chosen",
                  state === "next" && "border-input bg-background",
                )}
              />
              {state === "done" ? (
                <Tick
                  size={12}
                  strokeWidth={4}
                  className="relative col-start-1 row-start-1 text-primary-foreground"
                />
              ) : null}
            </span>
            <div className="min-w-0">
              <span className="sr-only">{words[state]}: </span>
              <span
                className={clsx(
                  state === "now" && "type-sub font-semibold text-primary",
                  state === "next" && "text-muted-foreground",
                )}
              >
                {title}
              </span>
              {text ? <p>{text}</p> : null}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

/** Questions that open in place. They work without JavaScript. */
export function Questions({
  items,
}: {
  items: readonly { readonly question: string; readonly answer: ReactNode }[];
}) {
  return (
    <div className="border-t border-border">
      {items.map(({ question, answer }) => (
        <details key={question} className="border-b border-border">
          <summary className="flex min-h-13 cursor-pointer items-center py-2 font-semibold">
            <span className="min-w-0 wrap-anywhere">{question}</span>
          </summary>
          <div className="pb-4 pl-5">{answer}</div>
        </details>
      ))}
    </div>
  );
}

/** In rupees with Indian grouping. */
export const rupees = (paise: number) =>
  `₹${(paise / 100).toLocaleString("en-IN", { minimumFractionDigits: paise % 100 === 0 ? 0 : 2 })}`;

/** Null: nobody has decided a price, and the page says so. */
export function PriceLine({
  paise,
  words,
}: {
  paise: number | null;
  words: { readonly price: string; readonly noPrice: string };
}) {
  return (
    <p>
      <span className="text-muted-foreground">{words.price}: </span>
      <span className={paise === null ? "" : "type-sub font-semibold tabular-nums"}>
        {paise === null ? words.noPrice : rupees(paise)}
      </span>
    </p>
  );
}

export function ProductCard({
  title,
  text,
  facts,
  price,
  action,
  level: Title = "h3",
}: {
  title: string;
  text: string;
  facts: readonly string[];
  price: ReactNode;
  action: ReactNode;
  /** Below which heading it stands. */
  level?: "h2" | "h3" | "h4";
}) {
  return (
    <article className="flex min-w-0 flex-col items-start gap-3 border border-t-4 border-border border-t-primary bg-background p-5">
      <Title className="type-sub wrap-anywhere">{title}</Title>
      <p className="wrap-anywhere">{text}</p>
      <ul className="text-muted-foreground">
        {facts.map((fact) => (
          <li key={fact}>{fact}</li>
        ))}
      </ul>
      {price}
      <div className="mt-auto pt-1">{action}</div>
    </article>
  );
}
