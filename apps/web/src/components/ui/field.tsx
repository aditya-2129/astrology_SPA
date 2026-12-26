"use client";

import { useId, type InputHTMLAttributes, type ReactNode, type Ref } from "react";
import { CircleX } from "lucide-react";
import { clsx } from "clsx";

export function FieldError({ id, children }: { id: string; children: ReactNode }) {
  return (
    <p id={id} className="flex items-start gap-1.5 type-small font-semibold text-danger">
      <CircleX size={18} aria-hidden className="mt-0.5 shrink-0" />
      <span>{children}</span>
    </p>
  );
}

export const inputClass = (error?: unknown) =>
  clsx(
    "type-body h-field w-full min-w-0 rounded-lg border bg-background px-3 py-2",
    error ? "border-2 border-danger" : "border-input",
  );

export interface FieldProps {
  label: string;
  hint?: ReactNode;
  error?: string | undefined;
  multiline?: boolean;
  ref?: Ref<HTMLInputElement>;
}

export function Field({
  label,
  hint,
  error,
  multiline,
  className,
  id,
  ref,
  ...rest
}: FieldProps & Omit<InputHTMLAttributes<HTMLInputElement>, "ref">) {
  const generated = useId();
  const fieldId = id ?? generated;
  const describedBy = clsx(hint && `${fieldId}-hint`, error && `${fieldId}-error`) || undefined;
  const shared = {
    id: fieldId,
    "aria-invalid": error ? true : undefined,
    "aria-describedby": describedBy,
    className: clsx(inputClass(error), className),
  } as const;
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <label htmlFor={fieldId} className="font-semibold">
        {label}
      </label>
      {multiline ? (
        <textarea {...(rest as object)} {...shared} rows={4} />
      ) : (
        <input ref={ref} {...rest} {...shared} />
      )}
      {hint ? (
        <p id={`${fieldId}-hint`} className="type-small text-muted-foreground">
          {hint}
        </p>
      ) : null}
      {error ? <FieldError id={`${fieldId}-error`}>{error}</FieldError> : null}
    </div>
  );
}

export function Check({
  label,
  hint,
  type = "checkbox",
  ref,
  ...rest
}: InputHTMLAttributes<HTMLInputElement> & {
  label: ReactNode;
  hint?: ReactNode;
  ref?: Ref<HTMLInputElement>;
}) {
  return (
    <label className="flex min-h-11 items-start gap-3 py-2">
      <input {...rest} ref={ref} type={type} className="mt-0.5 size-5 shrink-0 accent-primary" />
      <span className="min-w-0 break-words">
        {label}
        {hint ? <span className="block type-small text-muted-foreground">{hint}</span> : null}
      </span>
    </label>
  );
}

/** One of a few answers, as a card that is easy to press. */
export function Choice({
  label,
  ref,
  ...rest
}: Omit<InputHTMLAttributes<HTMLInputElement>, "type"> & {
  label: ReactNode;
  ref?: Ref<HTMLInputElement>;
}) {
  return (
    <label className="h-field flex min-w-0 cursor-pointer items-center gap-3 rounded-lg border border-input px-3 py-2 has-checked:border-primary has-checked:bg-chosen has-checked:ring-1 has-checked:ring-primary has-disabled:cursor-default">
      <input {...rest} ref={ref} type="radio" className="size-5 shrink-0 accent-primary" />
      <span className="min-w-0 wrap-anywhere">{label}</span>
    </label>
  );
}

/** A question with several fields or answers below it. */
export function Group({
  id,
  legend,
  hint,
  error,
  cards,
  children,
}: {
  id: string;
  legend: string;
  hint?: string | undefined;
  error?: string | undefined;
  /** Shows the answers as cards. Short ones stand two beside each other on a phone. */
  cards?: "short" | "long";
  children: ReactNode;
}) {
  const described = [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean);
  return (
    <fieldset
      id={id}
      tabIndex={-1}
      aria-describedby={described.join(" ") || undefined}
      className="flex min-w-0 flex-col gap-1"
    >
      <legend className="mb-2 font-semibold">{legend}</legend>
      {hint ? (
        <p id={`${id}-hint`} className="type-small -mt-1 mb-1 text-muted-foreground">
          {hint}
        </p>
      ) : null}
      {cards ? (
        <div
          className={clsx(
            "grid gap-2",
            cards === "short"
              ? "grid-cols-[repeat(auto-fit,minmax(min(100%,9rem),1fr))]"
              : "grid-cols-[repeat(auto-fit,minmax(min(100%,13rem),1fr))]",
          )}
        >
          {children}
        </div>
      ) : (
        children
      )}
      {error ? <FieldError id={`${id}-error`}>{error}</FieldError> : null}
    </fieldset>
  );
}
