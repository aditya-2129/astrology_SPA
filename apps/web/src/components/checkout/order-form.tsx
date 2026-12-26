"use client";

/** Form and review in one page, so what was typed stays in memory only. */
import { useEffect, useRef, useState, type FormEvent } from "react";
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
import { Frame, StepTitle, useReady } from "@/components/site/frame";
import { useSite } from "@/components/site/texts";
import { Button } from "@/components/ui/button";
import { buttonClass } from "@/components/ui/button-class";
import { Facts, PriceLine, rupees } from "@/components/ui/content";
import { Check, Choice, Field, FieldError, Group, inputClass } from "@/components/ui/field";
import { Notice } from "@/components/ui/notice";
import { PrivacyNotice } from "@/components/site/privacy-notice";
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
import { fill } from "@/lib/fill";
import { clockText, fieldText, longDate, orderProblem } from "@/lib/page-text";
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

const isStillOpen = ({ submitBy }: StartResult) => Date.parse(submitBy) - Date.now() > 60_000;

export function OrderForm({ offer }: { offer: Offer }) {
  const { t, language: pageLanguage } = useSite();
  const only = offer.languages.length === 1 ? offer.languages[0]! : null;
  const [typed, setForm] = useState<Form>(() => emptyForm(only?.code ?? ""));
  // The language of the page is suggested for the report until the customer chooses one.
  const suggested = offer.languages.some(({ code }) => code === pageLanguage) ? pageLanguage : "";
  const form: Form = { ...typed, language: typed.language || suggested };
  const [step, setStep] = useState<"form" | "review">("form");
  const [moved, setMoved] = useState(false);
  /** The version that was agreed to. In another language it is another text, and asks again. */
  const [agreedTo, setAgreedTo] = useState<string | null>(null);
  const agreed = agreedTo === offer.notice.version;
  /** Set once the server said that the clocks showed this time twice. */
  const [asksClock, setAsksClock] = useState(false);
  const [birth, setBirth] = useState<BirthCheck | null>(null);
  const [checkout, setCheckout] = useState<StartResult | null>(null);
  const [problems, setProblems] = useState<DetailProblems>({});
  const [problem, setProblem] = useState<OrderProblem | null>(null);
  const [busy, setBusy] = useState(false);
  // Before this, nothing may be typed or sent: the page would lose it when it takes over.
  const ready = useReady();
  /** Closed while we wait, so what is reviewed is what was checked. */
  const isOpen = ready && !busy;
  const summary = useRef<HTMLDivElement>(null);
  /** The checkout that was sent. It may be saved, so only the server can say that it has ended. */
  const sent = useRef<string | null>(null);
  /** Set when a refusal, not the person, leads back to the form. */
  const sentBack = useRef(false);

  useEffect(() => {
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
    problems[field] ? fieldText(t, field, problems[field]) : undefined;
  const refused = (fields: DetailProblems) => {
    if (fields.clock) setAsksClock(true);
    setProblems(fields);
    setProblem({ code: "invalid_details", fields });
  };

  /** The same checkout is used again after a problem, so a repeat never makes a second order. */
  async function begin(): Promise<StartResult | null> {
    if (checkout?.ref === sent.current && checkout) return checkout;
    if (checkout && isStillOpen(checkout)) return checkout;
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
        priceMinor: offer.priceMinor,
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
  const message = problem ? orderProblem(t, problem, "open") : null;
  const notice = message ? (
    <Notice
      ref={summary}
      type="error"
      role="alert"
      title={message[0]}
      action={
        problem?.code === "already_ordered" && checkout ? (
          <a className={buttonClass("secondary")} href={`/my-order/${checkout.ref}`}>
            {t.review.viewOrder}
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
                className="inline-flex min-h-11 items-center py-2 underline underline-offset-4"
                onClick={(event) => {
                  event.preventDefault();
                  const target = document.getElementById(id(field));
                  const input = target?.matches("fieldset")
                    ? target.querySelector("input")
                    : target;
                  (input ?? target)?.focus();
                }}
              >
                {fieldText(t, field, problem!.fields![field]!)}
              </a>
            </li>
          ))}
        </ul>
      ) : (
        message[1] || null
      )}
    </Notice>
  ) : null;

  const strip = offer.simulated ? "orders" : null;
  const aside = (
    <aside
      aria-labelledby="order-summary"
      className="flex h-fit flex-col gap-2 border-t-4 border-primary bg-surface p-5 lg:w-80 lg:shrink-0"
    >
      <h2 id="order-summary" className="type-sub">
        {offer.productName}
      </h2>
      {only ? <p>{fill(t.order.summaryLanguage, { name: only.name })}</p> : null}
      <PriceLine paise={offer.priceMinor} words={t.product} />
      <p>{t.order.noAccount}</p>
      <p>{t.order.noPayment}</p>
    </aside>
  );

  if (step === "review") {
    const date = birthDate(form);
    const recent = checkout?.recent;
    return (
      <Frame strip={strip} closed="links">
        <StepTitle key="review" focus={moved}>
          {t.review.title}
        </StepTitle>
        {notice}
        {recent && !problem ? (
          <Notice
            title={t.review.recentTitle}
            action={
              <a className={buttonClass("secondary")} href={`/my-order/${recent.ref}`}>
                {t.review.viewOrder}
              </a>
            }
          >
            {fill(t.review.recentBody, { number: recent.orderNumber })}
          </Notice>
        ) : null}
        <Facts
          rows={[
            [t.review.report, offer.productName],
            [
              t.product.price,
              offer.priceMinor === null ? t.product.noPrice : rupees(offer.priceMinor),
            ],
            [t.review.language, language],
            [t.review.relation, t.relations[form.relation as RelationName]],
            [t.review.buyerName, form.buyerName.trim()],
            ...(self ? [] : ([[t.review.subjectName, form.subjectName.trim()]] as const)),
            [t.review.phone, form.phone.trim()],
            [t.review.birthDate, longDate(t, date)],
            [
              t.review.birthTime,
              form.precision === "approximate" && form.margin
                ? fill(t.marginsAfter[form.margin], { time: form.birthTime })
                : form.birthTime,
            ],
            [t.review.place, birth?.place ?? ""],
            [t.review.clock, birth ? clockText(t, birth.offsetSeconds) : ""],
            [t.review.whatsapp, form.whatsapp ? t.review.yes : t.review.no],
            ...(offer.emailOffered
              ? ([[t.review.email, form.emailCopy ? form.email.trim() : t.review.no]] as const)
              : []),
            [t.review.keep, form.keep ? t.review.yes : t.review.no],
          ]}
        />
        {birth && birth.leftOut.length > 0 ? (
          <Notice title={t.review.leftOutTitle}>
            <ul className="list-disc pl-5">
              {birth.leftOut.map((part) => (
                <li key={part}>{t.leftOut[part]}</li>
              ))}
            </ul>
          </Notice>
        ) : null}
        {birth?.needsCheck ? (
          <Notice title={t.review.unsureTitle}>{t.review.unsureBody}</Notice>
        ) : null}
        <Button className="self-start" onClick={() => history.back()}>
          {t.review.edit}
        </Button>
        <PrivacyNotice notice={offer.notice} />
        <form method="post" noValidate onSubmit={place} className="flex flex-col gap-4">
          <div>
            <Check
              id={id("agreement")}
              label={offer.notice.agreement}
              checked={agreed}
              aria-invalid={problems.agreement ? true : undefined}
              aria-describedby={problems.agreement ? `${id("agreement")}-error` : undefined}
              onChange={(e) => setAgreedTo(e.target.checked ? offer.notice.version : null)}
            />
            {problems.agreement ? (
              <FieldError id={`${id("agreement")}-error`}>{errorOf("agreement")}</FieldError>
            ) : null}
          </div>
          <Button type="submit" kind="main" busy={busy} busyText={t.review.placing}>
            {recent ? t.review.placeAnother : t.review.submit}
          </Button>
        </form>
      </Frame>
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
      <Choice
        key={key}
        name={name}
        label={options[key]}
        checked={value === key}
        disabled={!isOpen}
        onChange={() => choose(key)}
      />
    ));

  return (
    <Frame strip={strip} closed="links" wide>
      <StepTitle key="form" focus={moved && !problem}>
        {t.order.title}
      </StepTitle>
      <noscript>
        <p className="font-semibold">{t.order.needsScript}</p>
      </noscript>
      <div className="flex flex-col gap-8 lg:flex-row-reverse lg:justify-end lg:gap-10">
        {aside}
        <form
          method="post"
          noValidate
          onSubmit={review}
          className="flex w-full max-w-2xl min-w-0 flex-col gap-7"
        >
          {notice}
          <Group
            cards="short"
            id={id("relation")}
            legend={t.order.relation}
            error={errorOf("relation")}
          >
            {radios<RelationName>("relation", t.relations, form.relation, (relation) =>
              setForm((old) => ({
                ...old,
                relation,
                subjectName: relation === "self" ? "" : old.subjectName,
              })),
            )}
          </Group>
          <Field {...text("buyerName", "buyerName", t.order.buyerName)} autoComplete="name" />
          {form.relation && !self ? (
            <Field
              {...text("subjectName", "subjectName", t.order.subjectName)}
              autoComplete="off"
            />
          ) : null}
          <div className="flex min-w-0 flex-col gap-1">
            <label htmlFor={id("phone")} className="font-semibold">
              {t.order.phone}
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
            <p id={`${id("phone")}-hint`} className="type-small text-muted-foreground">
              {t.order.phoneHint}
            </p>
            {problems.phone ? (
              <FieldError id={`${id("phone")}-error`}>{errorOf("phone")}</FieldError>
            ) : null}
          </div>
          <Group
            id={id("birthDate")}
            legend={t.order.birthDate}
            hint={t.order.birthDateHint}
            error={errorOf("birthDate")}
          >
            <div className="flex gap-3">
              {(
                [
                  ["day", t.order.day, 2],
                  ["month", t.order.month, 2],
                  ["year", t.order.year, 4],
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
            cards="long"
            id={id("timePrecision")}
            legend={t.order.precision}
            error={errorOf("timePrecision")}
          >
            {radios<TimePrecisionName>(
              "precision",
              t.precisions,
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
              {...text("birthTime", "birthTime", t.order.birthTime, t.order.birthTimeHint)}
              type="time"
              onChange={(e) => setMoment({ birthTime: e.target.value })}
            />
          ) : null}
          {form.precision === "approximate" ? (
            <Group
              cards="long"
              id={id("timeMargin")}
              legend={t.order.margin}
              error={errorOf("timeMargin")}
            >
              {radios(
                "margin",
                t.margins,
                form.margin,
                (margin) => setMoment({ margin }),
                MARGIN_ORDER.filter(
                  (key) => key === "more" || offer.time.margins.some((m) => String(m) === key),
                ),
              )}
            </Group>
          ) : null}
          {lacksTime(form) && !problems.timePrecision && !problems.timeMargin ? (
            <Notice type="warning" role="status" title={t.timeNeeded.title}>
              {t.timeNeeded.text}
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
              cards="short"
              id={id("clock")}
              legend={t.order.clock}
              hint={t.order.clockHint}
              error={errorOf("clock")}
            >
              {radios<ClockChoiceName>("clock", t.clocks, form.clock, (clock) =>
                set("clock", clock),
              )}
            </Group>
          ) : null}
          {only ? null : (
            <Group
              cards="short"
              id={id("language")}
              legend={t.order.language}
              error={errorOf("language")}
            >
              {radios(
                "language",
                Object.fromEntries(offer.languages.map((l) => [l.code, l.name])),
                form.language,
                (code) => set("language", code),
              )}
            </Group>
          )}
          <fieldset className="flex flex-col">
            <legend className="mb-1 font-semibold">{t.order.choices}</legend>
            <Check
              label={t.order.whatsapp}
              hint={t.order.whatsappHint}
              checked={form.whatsapp}
              disabled={!isOpen}
              onChange={(e) => set("whatsapp", e.target.checked)}
            />
            {offer.emailOffered ? (
              <Check
                label={t.order.emailCopy}
                checked={form.emailCopy}
                disabled={!isOpen}
                onChange={(e) => set("emailCopy", e.target.checked)}
              />
            ) : null}
            {offer.emailOffered && form.emailCopy ? (
              <Field {...text("email", "email", t.order.email)} type="email" autoComplete="email" />
            ) : null}
            <Check
              label={t.order.keep}
              hint={t.order.keepHint}
              checked={form.keep}
              disabled={!isOpen}
              onChange={(e) => set("keep", e.target.checked)}
            />
          </fieldset>
          <div aria-hidden className="absolute -left-[999rem] size-px overflow-hidden">
            <label htmlFor="order-website">{t.order.trap}</label>
            <input
              id="order-website"
              tabIndex={-1}
              autoComplete="off"
              value={form.website}
              onChange={(e) => set("website", e.target.value)}
            />
          </div>
          <Button type="submit" kind="main" disabled={!ready} busy={busy} busyText={t.frame.moment}>
            {t.order.review}
          </Button>
        </form>
      </div>
    </Frame>
  );
}
