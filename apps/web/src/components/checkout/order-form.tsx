"use client";

/** Form and review in one page, so what was typed stays in memory only. */
import { lazy, Suspense, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import type {
  BirthCheck,
  ClockChoiceName,
  DetailField,
  DetailProblems,
  FormFieldKeyName,
  Offer,
  OfferFormField,
  RelationName,
  StartBody,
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
  agreementKey,
  birthBody,
  birthDate,
  checkForm,
  clearHiddenValues,
  emptyForm,
  errorFieldOrder,
  isFieldVisible,
  lacksTime,
  offerField,
  toBody,
  type FormConditionState,
  type OrderForm as Form,
} from "@/lib/checkout-form";
import { fill } from "@/lib/fill";
import { clockText, fieldText, longDate, orderProblem } from "@/lib/page-text";
import type { Texts } from "@/text/en";
import { TownField } from "./town-field";

// Guests never need the signed-in profile selection code.
const ProfilePicker = lazy(async () => ({
  default: (await import("./profile-picker")).ProfilePicker,
}));

const id = (field: DetailField) => `order-${field}`;

const MARGIN_ORDER = ["5", "15", "30", "60", "more"] as const;

const CHOICE_GROUP_KEYS = new Set<FormFieldKeyName>([
  "delivery_whatsapp",
  "delivery_email",
  "email",
  "profile_saving",
]);

const isStillOpen = ({ submitBy }: StartResult) => Date.parse(submitBy) - Date.now() > 60_000;

function fieldLabel(t: Texts, key: string, fallback: string): string {
  switch (key) {
    case "order.relation":
      return t.order.relation;
    case "order.buyerName":
      return t.order.buyerName;
    case "order.subjectName":
      return t.order.subjectName;
    case "order.phone":
      return t.order.phone;
    case "order.birthDate":
      return t.order.birthDate;
    case "order.precision":
      return t.order.precision;
    case "order.birthTime":
      return t.order.birthTime;
    case "order.margin":
      return t.order.margin;
    case "town.label":
      return t.town.label;
    case "order.clock":
      return t.order.clock;
    case "order.language":
      return t.order.language;
    case "order.whatsapp":
      return t.order.whatsapp;
    case "order.emailCopy":
      return t.order.emailCopy;
    case "order.email":
      return t.order.email;
    case "order.keep":
      return t.order.keep;
    default:
      return fallback;
  }
}

export function OrderForm({ offer, canReuse }: { offer: Offer; canReuse: boolean }) {
  const { t, language: pageLanguage } = useSite();
  const only = offer.languages.length === 1 ? offer.languages[0]! : null;
  const relationDef = offerField(offer, "relation");
  const allowedRelations = (relationDef?.options ??
    Object.keys(t.relations)) as readonly RelationName[];
  const onlyRelation = allowedRelations.length === 1 ? allowedRelations[0]! : null;
  const [sessionEpoch, setSessionEpoch] = useState(0);
  // Reset the town search text and matches only when replacing the whole profile.
  const [townRevision, setTownRevision] = useState(0);
  const usedProfile = useRef(false);
  useEffect(() => {
    if (!canReuse || typeof BroadcastChannel === "undefined") return;
    const channel = new BroadcastChannel("av-session");
    channel.onmessage = () => {
      setSessionEpoch((epoch) => epoch + 1);
      if (usedProfile.current) location.reload();
    };
    return () => channel.close();
  }, [canReuse]);
  const [typed, setForm] = useState<Form>(() => emptyForm(only?.code ?? ""));
  // The language of the page is suggested for the report until the customer chooses one.
  const suggested = offer.languages.some(({ code }) => code === pageLanguage) ? pageLanguage : "";
  const form: Form = {
    ...typed,
    language: typed.language || suggested,
    relation: typed.relation || onlyRelation || "",
  };
  const [step, setStep] = useState<"form" | "review">("form");
  const [moved, setMoved] = useState(false);
  /** The exact notice, language, price and offer fingerprint agreed to. */
  const [agreedTo, setAgreedTo] = useState<string | null>(null);
  const activeFingerprint = offer.fingerprints[form.language] ?? "";
  const activeAgreement = agreementKey(offer, form.language);
  const agreed = agreedTo !== null && agreedTo === activeAgreement;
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
  /** The exact offer/notice/language tuple the active unused checkout cookie is bound to. */
  const checkoutBoundTo = useRef<string | null>(null);
  /** Set when a refusal, not the person, leads back to the form. */
  const sentBack = useRef(false);
  const checkoutKey = `${offer.slug}|${activeAgreement}`;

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

  const updateForm = (change: (old: Form) => Form, nextAsksClock = asksClock) =>
    setForm((old) => clearHiddenValues(change(old), offer, nextAsksClock));
  const set = <K extends keyof Form>(key: K, value: Form[K]) =>
    updateForm((old) => ({ ...old, [key]: value }));
  /** Another date, time or place is another question, so an earlier answer about it is dropped. */
  const setMoment = (change: Partial<Form>) => {
    setAsksClock(false);
    updateForm((old) => ({ ...old, ...change, clock: "" }), false);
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
    if (checkout && isStillOpen(checkout) && checkoutBoundTo.current === checkoutKey) {
      return checkout;
    }
    if (!activeFingerprint) {
      refused({ language: "missing" });
      return null;
    }
    const body: StartBody = {
      product: offer.slug,
      language: form.language,
      noticeLanguage: offer.notice.language,
      offer: activeFingerprint,
      ...(checkout && checkout.ref !== sent.current ? { replace: checkout.ref } : {}),
    };
    const answer = await orderFetch<StartResult>("checkout/start", body);
    if (answer.ok) {
      checkoutBoundTo.current = checkoutKey;
      setCheckout(answer.data);
      return answer.data;
    }
    if (
      answer.code === "offer_changed" ||
      answer.code === "notice_changed" ||
      answer.code === "price_changed"
    ) {
      checkoutBoundTo.current = null;
      setCheckout(null);
      setAgreedTo(null);
    }
    // Starting saves nothing, so a lost answer is no different from a failed one.
    setProblem(answer.code === "unknown_outcome" ? { code: "unavailable" } : answer);
    return null;
  }

  async function review(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setProblem(null);
    const cleaned = clearHiddenValues(form, offer, asksClock);
    setForm(cleaned);
    const found = checkForm(cleaned, offer);
    if (Object.keys(found).length > 0) return refused(found);
    setProblems({});
    setBusy(true);
    const checked = await orderFetch<BirthCheck>("checkout/birth", birthBody(cleaned));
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
        offer: activeFingerprint,
      }),
    );
    if (answer.ok) {
      // Replaces the review, so Back does not lead to a form that was already sent.
      location.replace(`/my-order/${answer.data.ref}`);
      return;
    }
    setBusy(false);
    if (answer.code === "checkout_expired") {
      checkoutBoundTo.current = null;
      setCheckout(null);
    }
    if (
      answer.code === "offer_changed" ||
      answer.code === "notice_changed" ||
      answer.code === "price_changed"
    ) {
      checkoutBoundTo.current = null;
      setCheckout(null);
      setAgreedTo(null);
      setProblem(answer);
      return;
    }
    if (answer.code === "order_unavailable") {
      checkoutBoundTo.current = null;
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

  const reuseNotice = ["order-notice.v2", "order-notice.hi.v2"].includes(offer.notice.version);
  const self = form.relation === "self";
  const conditionState: FormConditionState = {
    relation: form.relation,
    precision: form.precision,
    emailOffered: offer.emailOffered,
    emailCopy: form.emailCopy,
    asksClock,
  };
  const language = offer.languages.find((l) => l.code === form.language)?.name ?? "";
  const listed = errorFieldOrder(offer).filter((field) => problem?.fields?.[field]);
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
            [reuseNotice ? t.order.reuse : t.review.keep, form.keep ? t.review.yes : t.review.no],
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
              hint={t.order.immediate}
              label={offer.notice.agreement}
              checked={agreed}
              aria-invalid={problems.agreement ? true : undefined}
              aria-describedby={problems.agreement ? `${id("agreement")}-error` : undefined}
              onChange={(e) => setAgreedTo(e.target.checked ? activeAgreement : null)}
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

  const hasTimeMargin = Boolean(offerField(offer, "time_margin"));
  const timeWarningNode =
    lacksTime(form) && !problems.timePrecision && !problems.timeMargin ? (
      <Notice key="time-needed" type="warning" role="status" title={t.timeNeeded.title}>
        {t.timeNeeded.text}
      </Notice>
    ) : null;

  const renderField = (field: OfferFormField): ReactNode => {
    if (!isFieldVisible(field.when, conditionState)) return null;
    switch (field.key) {
      case "relation":
        if (onlyRelation) return null;
        return (
          <Group
            key={field.key}
            cards="short"
            id={id("relation")}
            legend={fieldLabel(t, field.labelKey, t.order.relation)}
            error={errorOf("relation")}
          >
            {radios<RelationName>(
              "relation",
              t.relations,
              form.relation,
              (relation) =>
                updateForm((old) => ({
                  ...old,
                  relation,
                  keep: reuseNotice && relation !== "self" ? false : old.keep,
                  subjectName: relation === "self" ? "" : old.subjectName,
                })),
              allowedRelations,
            )}
          </Group>
        );
      case "buyer_name":
        return (
          <Field
            key={field.key}
            {...text("buyerName", "buyerName", fieldLabel(t, field.labelKey, t.order.buyerName))}
            autoComplete="name"
          />
        );
      case "subject_name":
        return (
          <Field
            key={field.key}
            {...text(
              "subjectName",
              "subjectName",
              fieldLabel(t, field.labelKey, t.order.subjectName),
            )}
            autoComplete="off"
          />
        );
      case "phone":
        return (
          <div key={field.key} className="flex min-w-0 flex-col gap-1">
            <label htmlFor={id("phone")} className="font-semibold">
              {fieldLabel(t, field.labelKey, t.order.phone)}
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
        );
      case "birth_date":
        return (
          <Group
            key={field.key}
            id={id("birthDate")}
            legend={fieldLabel(t, field.labelKey, t.order.birthDate)}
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
        );
      case "time_precision": {
        const offeredPrecisions = (field.options ??
          offer.time.precisions) as readonly TimePrecisionName[];
        return (
          <Group
            key={field.key}
            cards="long"
            id={id("timePrecision")}
            legend={fieldLabel(t, field.labelKey, t.order.precision)}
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
              [...offeredPrecisions, "unknown"],
            )}
          </Group>
        );
      }
      case "birth_time":
        return (
          <Field
            key={field.key}
            {...text(
              "birthTime",
              "birthTime",
              fieldLabel(t, field.labelKey, t.order.birthTime),
              t.order.birthTimeHint,
            )}
            type="time"
            onChange={(e) => setMoment({ birthTime: e.target.value })}
          />
        );
      case "time_margin": {
        const offeredMargins = field.options ?? offer.time.margins;
        return (
          <Group
            key={field.key}
            cards="long"
            id={id("timeMargin")}
            legend={fieldLabel(t, field.labelKey, t.order.margin)}
            error={errorOf("timeMargin")}
          >
            {radios(
              "margin",
              t.margins,
              form.margin,
              (margin) => setMoment({ margin }),
              MARGIN_ORDER.filter(
                (key) => key === "more" || offeredMargins.some((m) => String(m) === key),
              ),
            )}
          </Group>
        );
      }
      case "birth_place":
        return (
          <TownField
            key={field.key + townRevision}
            id={id("place")}
            town={form.town}
            ready={isOpen}
            error={errorOf("place")}
            onChoose={(town) => setMoment({ town })}
          />
        );
      case "clock": {
        const clockOptions = (field.options ?? Object.keys(t.clocks)) as readonly ClockChoiceName[];
        return (
          <Group
            key={field.key}
            cards="short"
            id={id("clock")}
            legend={fieldLabel(t, field.labelKey, t.order.clock)}
            hint={t.order.clockHint}
            error={errorOf("clock")}
          >
            {radios<ClockChoiceName>(
              "clock",
              t.clocks,
              form.clock,
              (clock) => set("clock", clock),
              clockOptions,
            )}
          </Group>
        );
      }
      case "language":
        if (only) return null;
        return (
          <Group
            key={field.key}
            cards="short"
            id={id("language")}
            legend={fieldLabel(t, field.labelKey, t.order.language)}
            error={errorOf("language")}
          >
            {radios(
              "language",
              Object.fromEntries(offer.languages.map((l) => [l.code, l.name])),
              form.language,
              (code) => set("language", code),
            )}
          </Group>
        );
      case "delivery_whatsapp":
        return (
          <Check
            key={field.key}
            label={fieldLabel(t, field.labelKey, t.order.whatsapp)}
            hint={t.order.whatsappHint}
            checked={form.whatsapp}
            disabled={!isOpen}
            onChange={(e) => set("whatsapp", e.target.checked)}
          />
        );
      case "delivery_email":
        return (
          <Check
            key={field.key}
            label={fieldLabel(t, field.labelKey, t.order.emailCopy)}
            checked={form.emailCopy}
            disabled={!isOpen}
            onChange={(e) => set("emailCopy", e.target.checked)}
          />
        );
      case "email":
        return (
          <Field
            key={field.key}
            {...text("email", "email", fieldLabel(t, field.labelKey, t.order.email))}
            type="email"
            autoComplete="email"
          />
        );
      case "profile_saving":
        return (
          <Check
            key={field.key}
            label={reuseNotice ? t.order.reuse : fieldLabel(t, field.labelKey, t.order.keep)}
            hint={reuseNotice ? t.order.reuseHint : t.order.keepHint}
            checked={form.keep}
            disabled={!isOpen || (reuseNotice && !self)}
            onChange={(e) => set("keep", e.target.checked)}
          />
        );
    }
  };

  // Render in the published order, grouping consecutive optional choices in one fieldset.
  const renderedFields: ReactNode[] = [];
  let warningShown = false;
  for (let i = 0; i < offer.form.fields.length;) {
    const field = offer.form.fields[i]!;
    if (CHOICE_GROUP_KEYS.has(field.key)) {
      const groupNodes: ReactNode[] = [];
      const start = i;
      while (i < offer.form.fields.length && CHOICE_GROUP_KEYS.has(offer.form.fields[i]!.key)) {
        const node = renderField(offer.form.fields[i]!);
        if (node) groupNodes.push(node);
        i += 1;
      }
      if (groupNodes.length > 0) {
        renderedFields.push(
          <fieldset key={`choices-${start}`} className="flex flex-col">
            <legend className="mb-1 font-semibold">{t.order.choices}</legend>
            {groupNodes}
          </fieldset>,
        );
      }
      continue;
    }
    const node = renderField(field);
    if (node) renderedFields.push(node);
    if (
      !warningShown &&
      timeWarningNode &&
      ((hasTimeMargin && field.key === "time_margin") ||
        (!hasTimeMargin && field.key === "time_precision"))
    ) {
      renderedFields.push(timeWarningNode);
      warningShown = true;
    }
    i += 1;
  }
  if (!warningShown && timeWarningNode) renderedFields.push(timeWarningNode);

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
          {canReuse && (
            <Suspense fallback={null}>
              <ProfilePicker
                sessionKey={String(sessionEpoch)}
                productSlug={offer.slug}
                texts={t.profiles}
                disabled={busy}
                onSelect={(profile) => {
                  usedProfile.current = true;
                  setTownRevision((revision) => revision + 1);
                  const [year, month, day] = profile.birthDate.split("-");
                  setAgreedTo(null);
                  setMoment({
                    relation: "self",
                    buyerName: profile.name,
                    subjectName: "",
                    year: year!,
                    month: month!,
                    day: day!,
                    town: profile.town,
                    precision: profile.needsCorrection.includes("timePrecision")
                      ? ""
                      : profile.timePrecision,
                    margin: profile.marginMinutes
                      ? (String(profile.marginMinutes) as Form["margin"])
                      : "",
                    birthTime: profile.birthTime ?? "",
                    keep: false,
                  });
                }}
                onClear={() => {
                  if (!usedProfile.current) return;
                  usedProfile.current = false;
                  setTownRevision((revision) => revision + 1);
                  setAgreedTo(null);
                  setForm(emptyForm(form.language));
                }}
              />
            </Suspense>
          )}
          {renderedFields}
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
