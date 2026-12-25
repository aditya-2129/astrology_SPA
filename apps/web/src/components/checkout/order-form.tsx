"use client";

/** Form and review in one page, so what was typed stays in memory only. */
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import type {
  BirthCheck,
  ClockChoiceName,
  DetailField,
  DetailProblems,
  Offer,
  RelationName,
  StartResult,
  SubmitResult,
  TimePrecisionName,
} from "@arthaveda/checkout/contract";
import {
  Button,
  Check,
  Field,
  FieldError,
  Notice,
  buttonClass,
  inputClass,
} from "@/components/admin/ui";
import { orderFetch, type OrderProblem } from "@/lib/checkout-client";
import {
  birthBody,
  birthDate,
  checkForm,
  emptyForm,
  lacksTime,
  toBody,
  type OrderForm as Form,
} from "@/lib/checkout-form";
import {
  CLOCKS,
  LEFT_OUT,
  MARGINS,
  PRECISIONS,
  RELATIONS,
  TIME_NEEDED,
  clockText,
  fieldText,
  longDate,
  problemText,
} from "@/lib/checkout-text";
import { OrderFrame, StepTitle } from "./frame";
import { TownField } from "./town-field";

const id = (field: DetailField) => `order-${field}`;
const ORDER: DetailField[] = [
  "relation",
  "buyerName",
  "subjectName",
  "phone",
  "birthDate",
  "timePrecision",
  "birthTime",
  "timeMargin",
  "place",
  "clock",
  "language",
  "email",
  "agreement",
];

const MARGIN_ORDER = ["5", "15", "30", "60", "more"] as const;

function Group({
  field,
  legend,
  hint,
  error,
  children,
}: {
  field: DetailField;
  legend: string;
  hint?: string;
  error?: string | undefined;
  children: ReactNode;
}) {
  const described = [hint && `${id(field)}-hint`, error && `${id(field)}-error`].filter(Boolean);
  return (
    <fieldset
      id={id(field)}
      tabIndex={-1}
      aria-describedby={described.join(" ") || undefined}
      className="flex min-w-0 flex-col gap-1"
    >
      <legend className="mb-1 font-semibold">{legend}</legend>
      {hint ? (
        <p id={`${id(field)}-hint`} className="text-sm text-muted-foreground">
          {hint}
        </p>
      ) : null}
      {children}
      {error ? <FieldError id={`${id(field)}-error`}>{error}</FieldError> : null}
    </fieldset>
  );
}

function Rows({ rows }: { rows: readonly (readonly [string, string])[] }) {
  return (
    <dl className="grid gap-x-4 gap-y-3 sm:grid-cols-[12rem_1fr]">
      {rows.map(([name, value]) => (
        <div key={name} className="contents">
          <dt className="text-muted-foreground max-sm:-mb-3">{name}</dt>
          <dd className="font-semibold wrap-anywhere">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function OrderForm({ offer }: { offer: Offer }) {
  const only = offer.languages.length === 1 ? offer.languages[0]! : null;
  const [form, setForm] = useState<Form>(() => emptyForm(only?.code ?? ""));
  const [step, setStep] = useState<"form" | "review">("form");
  const [moved, setMoved] = useState(false);
  const [agreed, setAgreed] = useState(false);
  /** Set once the server said that the clocks showed this time twice. */
  const [asksClock, setAsksClock] = useState(false);
  const [birth, setBirth] = useState<BirthCheck | null>(null);
  const [checkout, setCheckout] = useState<StartResult | null>(null);
  const [problems, setProblems] = useState<DetailProblems>({});
  const [problem, setProblem] = useState<OrderProblem | null>(null);
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState(false);
  /** Closed while we wait, so what is reviewed is what was checked. */
  const isOpen = ready && !busy;
  const summary = useRef<HTMLDivElement>(null);
  /** The checkout that was sent. It may be saved, so only the server can say that it has ended. */
  const sent = useRef<string | null>(null);
  /** Set when a refusal, not the person, leads back to the form. */
  const sentBack = useRef(false);

  useEffect(() => {
    // Before this, nothing may be typed or sent: the page would lose it when it takes over.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setReady(true);
    // The browser's own Back goes from the review to the form, with everything still filled in.
    const back = () => {
      setStep("form");
      if (!sentBack.current) setProblem(null);
      sentBack.current = false;
    };
    addEventListener("popstate", back);
    return () => removeEventListener("popstate", back);
  }, []);
  useEffect(() => {
    if (problem) summary.current?.focus();
  }, [problem, step]);

  const set = <K extends keyof Form>(key: K, value: Form[K]) =>
    setForm((old) => ({ ...old, [key]: value }));
  /** Another date, time or place is another question, so an earlier answer about it is dropped. */
  const setMoment = (change: Partial<Form>) => {
    setForm((old) => ({ ...old, ...change, clock: "" }));
    setAsksClock(false);
  };
  const errorOf = (field: DetailField) =>
    problems[field] ? fieldText(field, problems[field]) : undefined;
  const refused = (fields: DetailProblems) => {
    if (fields.clock) setAsksClock(true);
    setProblems(fields);
    setProblem({ code: "invalid_details", fields });
  };

  /** The same checkout is used again after a problem, so a repeat never makes a second order. */
  async function begin(): Promise<StartResult | null> {
    if (checkout?.ref === sent.current && checkout) return checkout;
    if (checkout && Date.parse(checkout.submitBy) - Date.now() > 60_000) return checkout;
    const answer = await orderFetch<StartResult>("checkout/start", { product: offer.slug });
    if (answer.ok) {
      setCheckout(answer.data);
      return answer.data;
    }
    // Starting saves nothing, so a lost answer is no different from a failed one.
    setProblem(answer.code === "unknown_outcome" ? { code: "unavailable" } : answer);
    return null;
  }

  async function review(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setProblem(null);
    const found = checkForm(form);
    if (Object.keys(found).length > 0) return refused(found);
    setProblems({});
    setBusy(true);
    const checked = await orderFetch<BirthCheck>("checkout/birth", birthBody(form));
    if (!checked.ok) {
      setBusy(false);
      if (checked.fields) return refused(checked.fields);
      // Nothing was saved, so a lost answer is no different from a failed one.
      setProblem(checked.code === "unknown_outcome" ? { code: "unavailable" } : checked);
      return;
    }
    setBirth(checked.data);
    const started = await begin();
    setBusy(false);
    if (!started) return;
    history.pushState(null, "");
    setMoved(true);
    setStep("review");
    scrollTo(0, 0);
  }

  async function place(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setProblem(null);
    if (!agreed) return refused({ agreement: "missing" });
    setProblems({});
    setBusy(true);
    const started = await begin();
    if (!started) return setBusy(false);
    if (started.recent && started.recent.ref !== checkout?.recent?.ref) {
      // An order this page did not know about. Show it before placing another one.
      setBusy(false);
      scrollTo(0, 0);
      return;
    }
    sent.current = started.ref;
    const answer = await orderFetch<SubmitResult>(
      "checkout/submit",
      toBody(form, {
        ref: started.ref,
        noticeVersion: offer.notice.version,
        agreed,
        emailOffered: offer.emailOffered,
      }),
    );
    if (answer.ok) {
      // Replaces the review, so Back does not lead to a form that was already sent.
      location.replace(`/my-order/${answer.data.ref}`);
      return;
    }
    setBusy(false);
    if (answer.code === "checkout_expired") setCheckout(null);
    if (answer.code === "order_unavailable") {
      setCheckout(null);
      setProblem({ code: "ended" });
      return;
    }
    if (answer.code === "invalid_details" && answer.fields) {
      refused(answer.fields);
      if (Object.keys(answer.fields).some((field) => field !== "agreement")) {
        sentBack.current = true;
        history.back();
      }
      return;
    }
    setProblem(answer);
  }

  const self = form.relation === "self";
  const language = offer.languages.find((l) => l.code === form.language)?.name ?? "";
  const listed = ORDER.filter((field) => problem?.fields?.[field]);
  const message = problem ? problemText(problem) : null;
  const notice = message ? (
    <Notice
      ref={summary}
      type="error"
      role="alert"
      title={message[0]}
      action={
        problem?.code === "already_ordered" && checkout ? (
          <a className={buttonClass("secondary")} href={`/my-order/${checkout.ref}`}>
            View that order
          </a>
        ) : undefined
      }
    >
      {listed.length > 0 ? (
        <ul className="flex flex-col">
          {listed.map((field) => (
            <li key={field}>
              <a
                href={`#${id(field)}`}
                className="inline-flex min-h-11 items-center underline underline-offset-4"
                onClick={(event) => {
                  event.preventDefault();
                  const target = document.getElementById(id(field));
                  const input = target?.matches("fieldset")
                    ? target.querySelector("input")
                    : target;
                  (input ?? target)?.focus();
                }}
              >
                {fieldText(field, problem!.fields![field]!)}
              </a>
            </li>
          ))}
        </ul>
      ) : (
        message[1] || null
      )}
    </Notice>
  ) : null;

  const aside = (
    <aside
      aria-labelledby="order-summary"
      className="flex h-fit flex-col gap-2 rounded-lg border border-border bg-surface p-4 lg:w-80 lg:shrink-0"
    >
      <h2 id="order-summary" className="font-semibold">
        {offer.productName}
      </h2>
      {only ? <p>Language: {only.name}</p> : null}
      <p>No account or password needed.</p>
      <p>Payments are not open. You will not be charged.</p>
    </aside>
  );

  if (step === "review") {
    const date = birthDate(form);
    const recent = checkout?.recent;
    return (
      <OrderFrame simulated={offer.simulated}>
        <StepTitle key="review" focus={moved}>
          Check your order
        </StepTitle>
        {notice}
        {recent && !problem ? (
          <Notice
            title="You placed an order for this report a short while ago"
            action={
              <a className={buttonClass("secondary")} href={`/my-order/${recent.ref}`}>
                View that order
              </a>
            }
          >
            Order {recent.orderNumber}. You can also place another one below.
          </Notice>
        ) : null}
        <Rows
          rows={[
            ["Report", offer.productName],
            ["Language", language],
            ["Report for", RELATIONS[form.relation as RelationName]],
            ["Your name", form.buyerName.trim()],
            ...(self ? [] : ([["Their name", form.subjectName.trim()]] as const)),
            ["Your mobile number", form.phone.trim()],
            ["Date of birth", longDate(date)],
            [
              "Time of birth",
              form.precision === "approximate" && form.margin
                ? `${form.birthTime}, ${MARGINS[form.margin].toLowerCase()}`
                : form.birthTime,
            ],
            ["Place of birth", birth?.place ?? ""],
            ["Clock time then", birth ? clockText(birth.offsetSeconds) : ""],
            ["WhatsApp", form.whatsapp ? "Yes" : "No"],
            ...(offer.emailOffered
              ? ([["Email copy", form.emailCopy ? form.email.trim() : "No"]] as const)
              : []),
            ["Keep birth details for a future account", form.keep ? "Yes" : "No"],
          ]}
        />
        {birth && birth.leftOut.length > 0 ? (
          <Notice title="Because the time is rough, your report leaves out:">
            <ul className="list-disc pl-5">
              {birth.leftOut.map((part) => (
                <li key={part}>{LEFT_OUT[part]}</li>
              ))}
            </ul>
          </Notice>
        ) : null}
        {birth?.needsCheck ? (
          <Notice title="We check the clock time first">
            The records about clocks at that time and place are not certain. A person looks at them
            before your report is prepared, so it can take longer.
          </Notice>
        ) : null}
        <Button className="self-start" onClick={() => history.back()}>
          Edit details
        </Button>
        <section
          aria-labelledby="notice-title"
          className="flex flex-col gap-3 rounded-lg border border-border p-4"
        >
          <h2 id="notice-title" className="text-lg font-semibold">
            {offer.notice.title}
          </h2>
          <p className="font-semibold text-warning">{offer.notice.draft}</p>
          {offer.notice.sections.map(({ heading, text }) => (
            <div key={heading}>
              <h3 className="font-semibold">{heading}</h3>
              <p>{text}</p>
            </div>
          ))}
        </section>
        <form method="post" noValidate onSubmit={place} className="flex flex-col gap-4">
          <div>
            <Check
              id={id("agreement")}
              label={offer.notice.agreement}
              checked={agreed}
              aria-invalid={problems.agreement ? true : undefined}
              aria-describedby={problems.agreement ? `${id("agreement")}-error` : undefined}
              onChange={(e) => setAgreed(e.target.checked)}
            />
            {problems.agreement ? (
              <FieldError id={`${id("agreement")}-error`}>{errorOf("agreement")}</FieldError>
            ) : null}
          </div>
          <Button type="submit" kind="main" busy={busy} busyText="Placing your order…">
            {recent ? "Place another order" : "Place order"}
          </Button>
        </form>
      </OrderFrame>
    );
  }

  const text = (field: DetailField, key: keyof Form, label: string, hint?: string) => ({
    id: id(field),
    label,
    hint,
    error: errorOf(field),
    readOnly: !isOpen,
    value: form[key] as string,
    onChange: (e: { target: { value: string } }) => set(key, e.target.value as never),
  });
  const radios = <T extends string>(
    name: string,
    options: Record<T, string>,
    value: T | "",
    choose: (value: T) => void,
    order: readonly T[] = Object.keys(options) as T[],
  ) =>
    order.map((key) => (
      <Check
        key={key}
        type="radio"
        name={name}
        label={options[key]}
        checked={value === key}
        disabled={!isOpen}
        onChange={() => choose(key)}
      />
    ));

  return (
    <OrderFrame simulated={offer.simulated} wide>
      <StepTitle key="form" focus={moved && !problem}>
        Order your report
      </StepTitle>
      <noscript>
        <p className="font-semibold">
          Ordering needs JavaScript. Switch it on and reload the page.
        </p>
      </noscript>
      <div className="flex flex-col gap-6 lg:flex-row-reverse lg:justify-end lg:gap-10">
        {aside}
        <form
          method="post"
          noValidate
          onSubmit={review}
          className="flex w-full max-w-[640px] min-w-0 flex-col gap-6"
        >
          {notice}
          <Group field="relation" legend="Who is the report for?" error={errorOf("relation")}>
            {radios<RelationName>("relation", RELATIONS, form.relation, (relation) =>
              setForm((old) => ({
                ...old,
                relation,
                subjectName: relation === "self" ? "" : old.subjectName,
              })),
            )}
          </Group>
          <Field {...text("buyerName", "buyerName", "Your name")} autoComplete="name" />
          {form.relation && !self ? (
            <Field {...text("subjectName", "subjectName", "Their name")} autoComplete="off" />
          ) : null}
          <div className="flex min-w-0 flex-col gap-1">
            <label htmlFor={id("phone")} className="font-semibold">
              Your mobile number
            </label>
            <div className="flex items-center gap-2">
              <span aria-hidden className="font-semibold">
                +91
              </span>
              <input
                id={id("phone")}
                type="tel"
                inputMode="tel"
                autoComplete="tel-national"
                readOnly={!isOpen}
                value={form.phone}
                aria-invalid={problems.phone ? true : undefined}
                aria-describedby={`${id("phone")}-hint${problems.phone ? ` ${id("phone")}-error` : ""}`}
                onChange={(e) => set("phone", e.target.value)}
                className={inputClass(problems.phone)}
              />
            </div>
            <p id={`${id("phone")}-hint`} className="text-sm text-muted-foreground">
              Indian mobile number. +91 is added for you.
            </p>
            {problems.phone ? (
              <FieldError id={`${id("phone")}-error`}>{errorOf("phone")}</FieldError>
            ) : null}
          </div>
          <Group
            field="birthDate"
            legend="Date of birth"
            hint="For example 5 11 1990. The person must be 18 or older."
            error={errorOf("birthDate")}
          >
            <div className="flex gap-3">
              {(
                [
                  ["day", "Day", 2],
                  ["month", "Month", 2],
                  ["year", "Year", 4],
                ] as const
              ).map(([key, label, max]) => (
                <div key={key} className={max === 4 ? "w-28" : "w-20"}>
                  <Field
                    label={label}
                    inputMode="numeric"
                    autoComplete="off"
                    maxLength={max}
                    readOnly={!isOpen}
                    value={form[key]}
                    aria-invalid={problems.birthDate ? true : undefined}
                    onChange={(e) => setMoment({ [key]: e.target.value })}
                  />
                </div>
              ))}
            </div>
          </Group>
          <Group
            field="timePrecision"
            legend="Do you know the birth time?"
            error={errorOf("timePrecision")}
          >
            {radios<TimePrecisionName>(
              "precision",
              PRECISIONS,
              form.precision,
              (precision) =>
                setMoment({
                  precision,
                  ...(precision === "unknown" ? { birthTime: "" } : {}),
                  ...(precision === "approximate" ? {} : { margin: "" as const }),
                }),
              // Whoever does not know the time may say so, and is told why it is needed.
              [...offer.time.precisions, "unknown"],
            )}
          </Group>
          {form.precision && form.precision !== "unknown" ? (
            <Field
              {...text(
                "birthTime",
                "birthTime",
                "Time of birth",
                "As written on birth papers, if you have them.",
              )}
              type="time"
              onChange={(e) => setMoment({ birthTime: e.target.value })}
            />
          ) : null}
          {form.precision === "approximate" ? (
            <Group
              field="timeMargin"
              legend="How close is this time?"
              error={errorOf("timeMargin")}
            >
              {radios(
                "margin",
                MARGINS,
                form.margin,
                (margin) => setMoment({ margin }),
                MARGIN_ORDER.filter(
                  (key) => key === "more" || offer.time.margins.some((m) => String(m) === key),
                ),
              )}
            </Group>
          ) : null}
          {lacksTime(form) && !problems.timePrecision && !problems.timeMargin ? (
            <Notice type="warning" role="status" title={TIME_NEEDED.title}>
              {TIME_NEEDED.text}
            </Notice>
          ) : null}
          <TownField
            id={id("place")}
            town={form.town}
            ready={isOpen}
            error={errorOf("place")}
            onChoose={(town) => setMoment({ town })}
          />
          {asksClock ? (
            <Group
              field="clock"
              legend="Which one was it?"
              hint="The clocks were set back that night, so this time came twice."
              error={errorOf("clock")}
            >
              {radios<ClockChoiceName>("clock", CLOCKS, form.clock, (clock) => set("clock", clock))}
            </Group>
          ) : null}
          {only ? null : (
            <Group field="language" legend="Report language" error={errorOf("language")}>
              {radios(
                "language",
                Object.fromEntries(offer.languages.map((l) => [l.code, l.name])),
                form.language,
                (code) => set("language", code),
              )}
            </Group>
          )}
          <fieldset className="flex flex-col">
            <legend className="mb-1 font-semibold">Your choices (optional)</legend>
            <Check
              label="Send it to me on WhatsApp"
              hint="WhatsApp delivery is not running yet. We only note your choice."
              checked={form.whatsapp}
              disabled={!isOpen}
              onChange={(e) => set("whatsapp", e.target.checked)}
            />
            {offer.emailOffered ? (
              <Check
                label="Also send a copy by email"
                checked={form.emailCopy}
                disabled={!isOpen}
                onChange={(e) => set("emailCopy", e.target.checked)}
              />
            ) : null}
            {offer.emailOffered && form.emailCopy ? (
              <Field {...text("email", "email", "Your email")} type="email" autoComplete="email" />
            ) : null}
            <Check
              label="Keep these birth details for my future account"
              hint="This works only once you have an account and have confirmed your number. Until then the details are deleted on the normal date."
              checked={form.keep}
              disabled={!isOpen}
              onChange={(e) => set("keep", e.target.checked)}
            />
          </fieldset>
          <div aria-hidden className="absolute -left-[999rem] size-px overflow-hidden">
            <label htmlFor="order-website">Leave this empty</label>
            <input
              id="order-website"
              tabIndex={-1}
              autoComplete="off"
              value={form.website}
              onChange={(e) => set("website", e.target.value)}
            />
          </div>
          <Button type="submit" kind="main" disabled={!ready} busy={busy} busyText="One moment…">
            Review order
          </Button>
        </form>
      </div>
    </OrderFrame>
  );
}
