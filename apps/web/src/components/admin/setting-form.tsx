"use client";

/**
 * The controls for each setting, and the checks of design section 7.3. The server has the last
 * word on every value: these only help the person.
 */
import { useState } from "react";
import { COLOUR_NAMES, CONDITION_NAMES, CONTACT_NAMES, START_NAMES } from "@/lib/admin-text";
import type { Language } from "./load";
import { Button, Check, Field, FieldError, StatusLabel, inputClass } from "./ui";

export interface Rule {
  field: string;
  operator: string;
  operand: string;
}

/** What the person is typing. Numbers stay text until they are sent. */
export type Form =
  | string
  | string[]
  | Rule[]
  | { default: string; supported: string[] }
  | { default: string; offered: string[] }
  | { primary: string; emailOptional: boolean; retentionDays: string; maxAttempts: string }
  | { maxAttempts: string; baseBackoffSeconds: string; maxBackoffSeconds: string }
  | Texts;
/** Several texts, each under the name it is saved with. */
type Texts = { texts: Record<string, string> };

type Obj = Record<string, unknown>;
export type Errors = Record<string, string>;

export function toForm(key: string, value: unknown): Form {
  const v = value as Obj;
  switch (key) {
    case "site.banner":
    case "site.contact":
      return { texts: { ...(value as Record<string, string>) } };
    case "commerce.maxPriceMinor":
      return String(Number(value) / 100);
    case "limits.familyProfiles":
      return String(value);
    case "commerce.currencies":
      return { default: String(v.default), supported: [...(v.supported as string[])] };
    case "language.policy":
      return { default: String(v.default), offered: [...(v.offered as string[])] };
    case "report.chapters":
      return [...(value as string[])];
    case "report.rules":
      return (value as { field: string; operator: string; value: unknown }[]).map((r) => ({
        field: r.field,
        operator: r.operator,
        operand: Array.isArray(r.value) ? r.value.join(", ") : String(r.value),
      }));
    case "delivery.policy":
      return {
        primary: String(v.primary),
        emailOptional: Boolean(v.emailOptional),
        retentionDays: String(v.retentionDays),
        maxAttempts: String(v.maxAttempts),
      };
    case "retry.jobs":
      return {
        maxAttempts: String(v.maxAttempts),
        baseBackoffSeconds: String(v.baseBackoffSeconds),
        maxBackoffSeconds: String(v.maxBackoffSeconds),
      };
    default:
      return String(value ?? "");
  }
}

const PRIVATE = /[^\s@]+@[^\s@]+\.[^\s@]+|https?:|www\.|\d[\d\s-]{8,}\d|sk[-_][A-Za-z0-9]{8,}/i;
const EMAIL = /^[a-z0-9][a-z0-9._+-]*@[a-z0-9-]+(\.[a-z0-9-]+)+$/i;
const PHONE = /^\+?\d[\d ]{6,18}\d$/;
const SHORT_NAME = /^[a-z][a-z0-9_-]{0,63}$/;
const FIELD_PATH = /^[a-z][a-zA-Z0-9]*(\.[a-z][a-zA-Z0-9]*){0,4}$/;

const trimmed = (form: Form) =>
  Object.fromEntries(
    Object.entries((form as Texts).texts).map(([field, text]) => [field, text.trim()]),
  );

/** The value to send, or what is wrong with each field. */
export function readForm(key: string, form: Form): { value: unknown; errors: Errors } {
  const errors: Errors = {};
  const number = (id: string, label: string, raw: string, min: number, max: number) => {
    const n = Number(raw);
    if (!raw.trim()) errors[id] = `Enter ${label.toLowerCase()}.`;
    else if (!Number.isInteger(n) || n < min || n > max)
      errors[id] = `Enter a whole number from ${min} to ${max.toLocaleString("en-IN")}.`;
    return n;
  };
  const plain = (id: string, text: string, max: number) => {
    if (text.length > max) errors[id] = `Use ${max} characters or fewer. You have ${text.length}.`;
    else if (/[<>`]/.test(text)) errors[id] = "Use plain text only. Remove < > ` and code.";
    else if (PRIVATE.test(text))
      errors[id] = "This looks like contact details or a secret key. Remove it.";
  };
  let value: unknown = form;
  switch (key) {
    case "site.notice":
      plain("f-value", form as string, 500);
      break;
    case "site.banner": {
      const { en = "", hi = "" } = trimmed(form);
      plain("f-en", en, 300);
      plain("f-hi", hi, 300);
      if (Boolean(en) !== Boolean(hi)) errors[en ? "f-hi" : "f-en"] = "Write it in both languages.";
      value = { en, hi };
      break;
    }
    case "site.contact": {
      const texts = trimmed(form);
      for (const [field, text] of Object.entries(texts)) {
        const most = field === "address" ? 300 : 120;
        if (text.length > most) errors[`f-${field}`] = `Use ${most} characters or fewer.`;
        else if (/[<>`\n]/.test(text)) errors[`f-${field}`] = "Use plain text on one line.";
        else if (text && /email/i.test(field) && !EMAIL.test(text))
          errors[`f-${field}`] = "Enter an email address, or leave it empty.";
        else if (text && /phone/i.test(field) && !PHONE.test(text))
          errors[`f-${field}`] = "Use only digits and spaces, with + at the start if you like.";
      }
      value = texts;
      break;
    }
    case "commerce.maxPriceMinor": {
      const raw = (form as string).replace(/,/g, "");
      const amount = Number(raw);
      if (!/^\d+(\.\d{1,2})?$/.test(raw) || amount > 100_000)
        errors["f-value"] = "Enter an amount from ₹0 to ₹1,00,000.";
      value = Math.round(amount * 100);
      break;
    }
    case "limits.familyProfiles":
      value = number("f-value", "family profiles", form as string, 1, 20);
      break;
    case "commerce.currencies": {
      const f = form as { default: string; supported: string[] };
      if (!f.supported.length) errors["f-value"] = "Choose at least one.";
      else if (!f.supported.includes(f.default))
        errors["f-value"] = "The main currency must be one of the ticked ones.";
      break;
    }
    case "language.policy": {
      const f = form as { default: string; offered: string[] };
      if (!f.offered.length) errors["f-value"] = "Choose at least one.";
      else if (!f.offered.includes(f.default))
        errors["f-value"] = "The main language must be one of the ticked ones.";
      break;
    }
    case "report.chapters":
      if (!(form as string[]).length) errors["f-value"] = "Choose at least one.";
      break;
    case "report.rules":
      value = (form as Rule[]).map((r, i) => {
        if (!r.field.trim()) errors[`f-field-${i}`] = "Enter field.";
        else if (!FIELD_PATH.test(r.field))
          errors[`f-field-${i}`] =
            "Start with a small letter. Use letters and numbers, with . between parts.";
        const scalar = /^-?\d+$/.test(r.operand) ? Number(r.operand) : r.operand;
        const needsNumber = r.operator === "greaterThan" || r.operator === "lessThan";
        const items = r.operand
          .split(",")
          .map((item) => item.trim())
          .filter(Boolean);
        if (r.operator !== "exists" && !r.operand.trim()) errors[`f-operand-${i}`] = "Enter value.";
        else if (needsNumber && typeof scalar !== "number")
          errors[`f-operand-${i}`] = "Enter a whole number from -1,000,000,000 to 1,000,000,000.";
        else if (r.operator === "in" && items.length > 50)
          errors[`f-operand-${i}`] = "Use 50 items or fewer.";
        else if (r.operator !== "exists")
          plain(`f-operand-${i}`, r.operand, r.operator === "in" ? 5000 : 100);
        return {
          field: r.field.trim(),
          operator: r.operator,
          value:
            r.operator === "exists" ? r.operand !== "false" : r.operator === "in" ? items : scalar,
        };
      });
      break;
    case "delivery.policy": {
      const f = form as Extract<Form, { primary: string }>;
      value = {
        primary: f.primary,
        websiteDownload: true,
        emailOptional: f.emailOptional,
        emailRequired: false,
        paidFallback: false,
        retentionDays: number("f-days", "keep reports for", f.retentionDays, 1, 365),
        maxAttempts: number("f-attempts", "delivery attempts", f.maxAttempts, 1, 10),
      };
      break;
    }
    case "retry.jobs": {
      const f = form as Extract<Form, { baseBackoffSeconds: string }>;
      const maxAttempts = number("f-attempts", "attempts", f.maxAttempts, 1, 10);
      const base = number("f-first", "first wait", f.baseBackoffSeconds, 10, 3600);
      const max = number("f-longest", "longest wait", f.maxBackoffSeconds, 10, 3600);
      if (!errors["f-first"] && !errors["f-longest"] && max < base)
        errors["f-longest"] = "The longest wait must be at least as long as the first wait.";
      value = { maxAttempts, baseBackoffSeconds: base, maxBackoffSeconds: max };
      break;
    }
  }
  return { value, errors };
}

interface Props {
  settingKey: string;
  form: Form;
  onChange: (form: Form) => void;
  onBlur: () => void;
  errors: Errors;
  languages: readonly Language[];
  disabled: boolean;
}

function Chapters({
  list,
  onChange,
  error,
}: {
  list: string[];
  onChange: (list: string[]) => void;
  error: string | undefined;
}) {
  const [name, setName] = useState("");
  const [problem, setProblem] = useState<string>();
  const [announce, setAnnounce] = useState("");
  const move = (from: number, to: number) => {
    const next = [...list];
    const [item] = next.splice(from, 1);
    next.splice(to, 0, item!);
    onChange(next);
    setAnnounce(`${item} is now ${to + 1} of ${list.length}`);
  };
  const add = () => {
    const value = name.trim();
    if (!SHORT_NAME.test(value))
      return setProblem("Start with a small letter. Use only small letters, numbers, - and _.");
    if (list.includes(value)) return setProblem(`${value} is already in the list.`);
    if (list.length >= 40) return setProblem("Use 40 chapters or fewer.");
    onChange([...list, value]);
    setName("");
    setProblem(undefined);
  };
  return (
    <div className="flex flex-col gap-3">
      <ol className="divide-y divide-border">
        {list.map((chapter, i) => (
          <li key={chapter} className="flex flex-wrap items-center gap-2 py-2">
            <span className="min-w-0 flex-1 basis-40 wrap-anywhere">
              {i + 1}. {chapter}
            </span>
            <Button aria-label={`Move up, ${chapter}`} onClick={() => i > 0 && move(i, i - 1)}>
              Move up
            </Button>
            <Button
              aria-label={`Move down, ${chapter}`}
              onClick={() => i < list.length - 1 && move(i, i + 1)}
            >
              Move down
            </Button>
            <Button
              aria-label={`Remove, ${chapter}`}
              onClick={() => onChange(list.filter((c) => c !== chapter))}
            >
              Remove
            </Button>
          </li>
        ))}
      </ol>
      <p role="status" className="sr-only">
        {announce}
      </p>
      {error ? <FieldError id="f-value-error">{error}</FieldError> : null}
      <Field
        id="f-value"
        label="New chapter name"
        hint="Small letters, numbers, - and _."
        value={name}
        error={problem}
        autoCapitalize="none"
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            add();
          }
        }}
      />
      <Button className="self-start" onClick={add}>
        Add chapter
      </Button>
    </div>
  );
}

export function SettingControls({
  settingKey,
  form,
  onChange,
  onBlur,
  errors,
  languages,
  disabled,
}: Props) {
  const content = () => {
    switch (settingKey) {
      case "site.notice":
        return (
          <Field
            id="f-value"
            label="Website notice"
            multiline
            hint={`Plain text only. No links, contact details or code. ${(form as string).length} of 500 characters`}
            error={errors["f-value"]}
            value={form as string}
            onChange={(e) => onChange(e.target.value)}
            onBlur={onBlur}
          />
        );
      case "site.banner":
      case "site.contact": {
        const { texts } = form as Texts;
        const isBanner = settingKey === "site.banner";
        const names: Record<string, string> = isBanner
          ? { en: "English", hi: "Hindi" }
          : CONTACT_NAMES;
        return (
          <>
            <p className="text-sm text-muted-foreground">
              {isBanner
                ? "Every visitor sees it at the top of every page. Leave both empty for no note."
                : "Everybody can read these on the website. Enter only what is true. A page shows a gap as missing."}
            </p>
            {Object.entries(names).map(([field, label]) => (
              <Field
                key={field}
                id={`f-${field}`}
                label={label}
                lang={field === "hi" ? "hi" : undefined}
                multiline={isBanner || field === "address"}
                value={texts[field] ?? ""}
                error={errors[`f-${field}`]}
                onChange={(e) => onChange({ texts: { ...texts, [field]: e.target.value } })}
                onBlur={onBlur}
              />
            ))}
          </>
        );
      }
      case "look.colour":
      case "look.start": {
        const isColour = settingKey === "look.colour";
        return (
          <fieldset>
            <legend className="sr-only">
              {isColour ? "Main colour" : "Top of the start page"}
            </legend>
            {Object.entries(isColour ? COLOUR_NAMES : START_NAMES).map(([value, label], at) => (
              <Check
                key={value}
                id={at === 0 ? "f-value" : undefined}
                type="radio"
                name="look"
                label={
                  <span className="inline-flex items-center gap-3">
                    {isColour ? (
                      <span
                        aria-hidden
                        data-main={value}
                        className="size-6 rounded border border-input bg-primary"
                      />
                    ) : null}
                    {label}
                  </span>
                }
                checked={form === value}
                onChange={() => onChange(value)}
              />
            ))}
          </fieldset>
        );
      }
      case "commerce.maxPriceMinor":
      case "limits.familyProfiles":
        return (
          <Field
            id="f-value"
            label={
              settingKey === "limits.familyProfiles"
                ? "Family profiles per customer"
                : "Highest price, in rupees"
            }
            hint={
              settingKey === "limits.familyProfiles"
                ? "A whole number from 1 to 20."
                : "A product that costs more cannot be published."
            }
            inputMode="decimal"
            error={errors["f-value"]}
            value={form as string}
            onChange={(e) => onChange(e.target.value)}
            onBlur={onBlur}
          />
        );
      case "commerce.currencies":
      case "language.policy": {
        const currency = settingKey === "commerce.currencies";
        const f = form as { default: string; supported?: string[]; offered?: string[] };
        const ticked = (currency ? f.supported : f.offered)!;
        const options = currency
          ? ["INR", "USD"].map((code) => ({ code, name: code, on: true }))
          : languages.map((l) => ({
              code: l.code,
              name: l.englishName,
              on: l.status === "enabled",
            }));
        const set = (list: string[], main = f.default) =>
          onChange(
            currency ? { default: main, supported: list } : { default: main, offered: list },
          );
        const shown = options.filter((o) => o.on || ticked.includes(o.code));
        const off = options.filter((o) => !shown.includes(o));
        const error = errors["f-value"];
        return (
          <>
            <fieldset aria-describedby={error ? "f-value-error" : undefined}>
              <legend className="font-semibold">
                {currency ? "Currencies" : "Languages offered"}
              </legend>
              {shown.map((o, i) => (
                <Check
                  key={o.code}
                  id={i === 0 ? "f-value" : undefined}
                  label={o.on ? o.name : `${o.name} (not on)`}
                  checked={ticked.includes(o.code)}
                  onChange={(e) =>
                    set(
                      e.target.checked
                        ? options
                            .map((x) => x.code)
                            .filter((c) => c === o.code || ticked.includes(c))
                        : ticked.filter((c) => c !== o.code),
                    )
                  }
                />
              ))}
              {off.length ? (
                <p className="text-sm text-muted-foreground">
                  Not on. Change this on Languages: {off.map((o) => o.name).join(", ")}.
                </p>
              ) : null}
            </fieldset>
            <fieldset>
              <legend className="font-semibold">
                {currency ? "Main currency" : "Main language"}
              </legend>
              {shown
                .filter((o) => ticked.includes(o.code))
                .map((o) => (
                  <Check
                    key={o.code}
                    type="radio"
                    name="main"
                    label={o.name}
                    checked={f.default === o.code}
                    onChange={() => set(ticked, o.code)}
                  />
                ))}
            </fieldset>
            {error ? <FieldError id="f-value-error">{error}</FieldError> : null}
          </>
        );
      }
      case "report.chapters":
        return <Chapters list={form as string[]} onChange={onChange} error={errors["f-value"]} />;
      case "report.rules": {
        const rules = form as Rule[];
        const set = (i: number, patch: Partial<Rule>) =>
          onChange(rules.map((r, j) => (j === i ? { ...r, ...patch } : r)));
        return (
          <>
            {rules.map((rule, i) => (
              <fieldset key={i} className="flex flex-col gap-3 border-t border-border pt-3">
                <legend className="font-semibold">Rule {i + 1}</legend>
                <div className="grid gap-3 md:grid-cols-3 md:items-start">
                  <Field
                    id={`f-field-${i}`}
                    label="Field"
                    value={rule.field}
                    autoCapitalize="none"
                    error={errors[`f-field-${i}`]}
                    onChange={(e) => set(i, { field: e.target.value })}
                    onBlur={onBlur}
                  />
                  <label className="flex flex-col gap-1">
                    <span className="font-semibold">Condition</span>
                    <select
                      className={inputClass()}
                      value={rule.operator}
                      onChange={(e) =>
                        set(i, {
                          operator: e.target.value,
                          operand: e.target.value === "exists" ? "true" : "",
                        })
                      }
                    >
                      {Object.entries(CONDITION_NAMES).map(([value, name]) => (
                        <option key={value} value={value}>
                          {name}
                        </option>
                      ))}
                    </select>
                  </label>
                  {rule.operator === "exists" ? (
                    <label className="flex flex-col gap-1">
                      <span className="font-semibold">Value</span>
                      <select
                        className={inputClass()}
                        value={rule.operand}
                        onChange={(e) => set(i, { operand: e.target.value })}
                      >
                        <option value="true">Yes</option>
                        <option value="false">No</option>
                      </select>
                    </label>
                  ) : (
                    <Field
                      id={`f-operand-${i}`}
                      label="Value"
                      hint={rule.operator === "in" ? "Separate items with commas." : undefined}
                      value={rule.operand}
                      error={errors[`f-operand-${i}`]}
                      onChange={(e) => set(i, { operand: e.target.value })}
                      onBlur={onBlur}
                    />
                  )}
                </div>
                <Button
                  className="self-start"
                  aria-label={`Remove, rule ${i + 1}`}
                  onClick={() => onChange(rules.filter((_, j) => j !== i))}
                >
                  Remove
                </Button>
              </fieldset>
            ))}
            {rules.length ? null : <p>No rules.</p>}
            <Button
              id="f-value"
              className="self-start"
              onClick={() =>
                rules.length < 50 &&
                onChange([...rules, { field: "", operator: "equals", operand: "" }])
              }
            >
              Add rule
            </Button>
          </>
        );
      }
      case "delivery.policy": {
        const f = form as Extract<Form, { primary: string }>;
        return (
          <>
            <fieldset>
              <legend className="font-semibold">Deliver first by</legend>
              {[
                ["website", "Website"],
                ["whatsapp", "WhatsApp"],
              ].map(([value, label]) => (
                <Check
                  key={value}
                  type="radio"
                  name="primary"
                  label={label}
                  checked={f.primary === value}
                  onChange={() => onChange({ ...f, primary: value! })}
                />
              ))}
            </fieldset>
            <Check
              label="Offer email as an extra"
              checked={f.emailOptional}
              onChange={(e) => onChange({ ...f, emailOptional: e.target.checked })}
            />
            <Field
              id="f-days"
              label="Keep reports for, in days (not used)"
              hint="Reports are always kept for 180 days after the order closes."
              inputMode="numeric"
              value={f.retentionDays}
              error={errors["f-days"]}
              onChange={(e) => onChange({ ...f, retentionDays: e.target.value })}
              onBlur={onBlur}
            />
            <Field
              id="f-attempts"
              label="Delivery attempts"
              inputMode="numeric"
              value={f.maxAttempts}
              error={errors["f-attempts"]}
              onChange={(e) => onChange({ ...f, maxAttempts: e.target.value })}
              onBlur={onBlur}
            />
            <ul className="flex flex-col gap-1">
              {[
                "Website download is always available",
                "Email is never required",
                "No paid fallback",
              ].map((rule) => (
                <li key={rule} className="flex flex-wrap items-center gap-2">
                  {rule} <StatusLabel status="fixed" />
                </li>
              ))}
            </ul>
          </>
        );
      }
      case "retry.jobs": {
        const f = form as Extract<Form, { baseBackoffSeconds: string }>;
        const input = (id: string, label: string, name: keyof typeof f, hint: string) => (
          <Field
            id={id}
            label={label}
            hint={hint}
            inputMode="numeric"
            value={f[name]}
            error={errors[id]}
            onChange={(e) => onChange({ ...f, [name]: e.target.value })}
            onBlur={onBlur}
          />
        );
        return (
          <>
            {input("f-attempts", "Attempts", "maxAttempts", "1 to 10.")}
            {input("f-first", "First wait", "baseBackoffSeconds", "10 to 3,600 seconds.")}
            {input("f-longest", "Longest wait", "maxBackoffSeconds", "10 to 3,600 seconds.")}
          </>
        );
      }
      default:
        return null;
    }
  };
  return (
    <fieldset disabled={disabled} className="flex min-w-0 flex-col gap-4">
      <legend className="sr-only">Value</legend>
      {content()}
    </fieldset>
  );
}
