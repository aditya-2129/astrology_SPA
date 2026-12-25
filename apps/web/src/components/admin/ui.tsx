"use client";

/** Plain elements used by every admin screen. See docs/phase-04/design.md section 3. */
import {
  useEffect,
  useId,
  useRef,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
  type Ref,
} from "react";
import {
  Archive,
  CircleCheck,
  CircleOff,
  CircleX,
  FlaskConical,
  Hourglass,
  Info,
  LoaderCircle,
  Lock,
  PencilLine,
  TriangleAlert,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { formatTime } from "@/lib/admin-text";

export const buttonClass = (kind: "main" | "secondary" | "danger" | "link" = "secondary") =>
  cn(
    "inline-flex min-h-11 items-center justify-center gap-2 rounded-lg px-4.5 py-2 text-center text-base font-semibold aria-disabled:opacity-70 disabled:cursor-not-allowed disabled:opacity-50",
    kind === "main" &&
      "border border-primary bg-primary text-primary-foreground hover:bg-primary-hover",
    kind === "secondary" && "border border-input bg-background hover:bg-surface",
    kind === "danger" && "border border-danger bg-danger text-white",
    kind === "link" && "px-1 text-primary underline underline-offset-4",
  );

export function Button({
  kind,
  busy,
  busyText,
  children,
  className,
  onClick,
  type = "button",
  ref,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  kind?: "main" | "secondary" | "danger" | "link";
  busy?: boolean;
  busyText?: string;
  ref?: Ref<HTMLButtonElement>;
}) {
  return (
    <button
      {...rest}
      ref={ref}
      type={type}
      aria-disabled={busy || rest["aria-disabled"] || undefined}
      className={cn(buttonClass(kind), className)}
      onClick={(event) => {
        // Stays focusable while running, and a second press does nothing.
        if (busy) return event.preventDefault();
        onClick?.(event);
      }}
    >
      {busy ? <LoaderCircle size={18} aria-hidden className="animate-spin" /> : null}
      {busy && busyText ? busyText : children}
    </button>
  );
}

export function FieldError({ id, children }: { id: string; children: ReactNode }) {
  return (
    <p id={id} className="flex items-start gap-1.5 text-sm font-semibold text-danger">
      <CircleX size={18} aria-hidden className="mt-0.5 shrink-0" />
      <span>{children}</span>
    </p>
  );
}

export const inputClass = (error?: unknown) =>
  cn(
    "min-h-12 w-full min-w-0 rounded-lg border bg-background px-3 py-2 text-base",
    error ? "border-2 border-danger" : "border-input",
  );

interface FieldProps {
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
  const describedBy = cn(hint && `${fieldId}-hint`, error && `${fieldId}-error`) || undefined;
  const shared = {
    id: fieldId,
    "aria-invalid": error ? true : undefined,
    "aria-describedby": describedBy,
    className: cn(inputClass(error), className),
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
        <p id={`${fieldId}-hint`} className="text-sm text-muted-foreground">
          {hint}
        </p>
      ) : null}
      {error ? <FieldError id={`${fieldId}-error`}>{error}</FieldError> : null}
    </div>
  );
}

/** One field, not six. Paste works, and it never submits by itself. */
export function CodeField(
  props: Omit<FieldProps, "label"> & {
    label?: string;
    disabled?: boolean;
    readOnly?: boolean;
    value: string;
    onValue: (value: string) => void;
  },
) {
  const { value, onValue, label = "6-digit code", ...rest } = props;
  return (
    <Field
      {...rest}
      label={label}
      value={value}
      inputMode="numeric"
      autoComplete="one-time-code"
      className="tabular-nums"
      onChange={(e) => onValue(e.target.value.replace(/\s/g, ""))}
    />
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
        {hint ? <span className="block text-sm text-muted-foreground">{hint}</span> : null}
      </span>
    </label>
  );
}

export function Switch({
  label,
  checked,
  onToggle,
  onText = "On",
  offText = "Off",
}: {
  label: string;
  checked: boolean;
  onToggle: () => void;
  onText?: string;
  offText?: string;
}) {
  return (
    <span className="inline-flex items-center gap-2">
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        onClick={onToggle}
        className="inline-flex min-h-11 min-w-12 items-center justify-center rounded-lg"
      >
        <span
          className={cn(
            "relative h-7 w-12 rounded-full border border-input",
            checked ? "bg-primary" : "bg-neutral-soft",
          )}
        >
          <span
            className={cn(
              "absolute top-0.5 left-0.5 size-5.5 rounded-full border border-input bg-white transition-transform duration-100",
              checked && "translate-x-5",
            )}
          />
        </span>
      </button>
      <span className="font-semibold" aria-hidden>
        {checked ? onText : offText}
      </span>
    </span>
  );
}

const STATUS = {
  draft: ["Draft", PencilLine, "border border-dashed border-neutral text-neutral"],
  in_review: ["In review", Hourglass, "bg-warning-soft text-warning"],
  live: ["Published, live now", CircleCheck, "bg-success-soft text-success"],
  published: ["Published, not live", CircleCheck, "bg-neutral-soft text-neutral"],
  ai_checked: ["Checked by AI", Info, "bg-info-soft text-info"],
  sent_back: ["Sent back", PencilLine, "bg-warning-soft text-warning"],
  approved: ["Approved by you", CircleCheck, "bg-neutral-soft text-neutral"],
  content_live: ["Published", CircleCheck, "bg-success-soft text-success"],
  withdrawn: ["Withdrawn", Archive, "bg-neutral-soft text-neutral"],
  retired: ["Retired", Archive, "bg-neutral-soft text-neutral"],
  disabled: ["Disabled", CircleOff, "border border-neutral text-neutral"],
  enabled: ["On", CircleCheck, "bg-success-soft text-success"],
  simulated: ["Simulated", FlaskConical, "bg-info-soft text-info"],
  fixed: ["Fixed", Lock, "text-neutral"],
} as const;

export type StatusName = keyof typeof STATUS;

export function StatusLabel({ status }: { status: StatusName }) {
  const [label, Icon, look] = STATUS[status];
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded px-2 py-0.5 text-sm font-semibold",
        look,
      )}
    >
      <Icon size={14} aria-hidden />
      {label}
    </span>
  );
}

export function Notice({
  type = "info",
  title,
  children,
  action,
  ref,
  role,
}: {
  type?: "info" | "warning" | "error";
  title: string;
  children?: ReactNode;
  action?: ReactNode;
  ref?: Ref<HTMLDivElement>;
  role?: "alert" | "status";
}) {
  const Icon = type === "info" ? Info : type === "warning" ? TriangleAlert : CircleX;
  return (
    <div
      ref={ref}
      role={role}
      tabIndex={-1}
      className={cn(
        "flex gap-3 rounded-lg border p-3",
        type === "info" && "border-info bg-info-soft",
        type === "warning" && "border-warning bg-warning-soft",
        type === "error" && "border-danger bg-danger-soft",
      )}
    >
      <Icon
        size={18}
        aria-hidden
        className={cn(
          "mt-1 shrink-0",
          type === "info" && "text-info",
          type === "warning" && "text-warning",
          type === "error" && "text-danger",
        )}
      />
      <div className="flex min-w-0 flex-col items-start gap-1">
        <p className="font-semibold">{title}</p>
        {children ? <div className="break-words">{children}</div> : null}
        {action ? <div className="mt-1 flex flex-wrap gap-2">{action}</div> : null}
      </div>
    </div>
  );
}

/** "Live now" next to "After publishing": how this admin explains itself. */
export function Compare({
  first,
  second,
  firstTitle = "Live now",
  secondTitle = "After publishing",
}: {
  first: ReactNode;
  second: ReactNode;
  firstTitle?: string;
  secondTitle?: string;
}) {
  const id = useId();
  const part = (key: string, title: string, body: ReactNode, look: string, heading: string) => (
    <section aria-labelledby={key} className={cn("min-w-0 p-3 wrap-anywhere", look)}>
      <h3 id={key} className={cn("text-sm font-semibold", heading)}>
        {title}
      </h3>
      <div className="mt-1 whitespace-pre-line">{body}</div>
    </section>
  );
  return (
    <div className="grid overflow-hidden rounded-lg border border-border md:grid-cols-2">
      {part(`${id}a`, firstTitle, first, "", "text-muted-foreground")}
      {part(
        `${id}b`,
        secondTitle,
        second,
        "border-t border-border bg-primary-soft md:border-t-0 md:border-l",
        "text-primary",
      )}
    </div>
  );
}

export function Time({ iso }: { iso: string }) {
  return (
    <time dateTime={iso} className="tabular-nums">
      {formatTime(iso)}
    </time>
  );
}

/** Phone: a sheet at the bottom. From 640 px: centred. */
export function Dialog({
  title,
  busy,
  onClose,
  children,
  buttons,
  side,
}: {
  title: string;
  busy?: boolean;
  onClose: () => void;
  children: ReactNode;
  buttons?: ReactNode;
  side?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const id = useId();
  useEffect(() => {
    const dialog = ref.current!;
    const opener = document.activeElement as HTMLElement | null;
    if (!dialog.open) dialog.showModal();
    const first = dialog.querySelector<HTMLElement>("[data-first]");
    (first ?? heading.current)?.focus();
    return () => {
      dialog.close();
      const back = opener?.isConnected ? opener : document.querySelector<HTMLElement>("h1");
      back?.focus();
    };
  }, []);
  return (
    <dialog
      ref={ref}
      aria-labelledby={id}
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onClose();
      }}
      className={cn(
        "sheet animate-in fade-in bg-background text-foreground duration-150",
        side
          ? "mr-0 ml-auto h-dvh max-h-dvh w-80 max-w-full p-4"
          : "mt-auto mb-0 max-h-[90dvh] w-full max-w-full rounded-t-2xl p-4 slide-in-from-bottom-2 sm:m-auto sm:w-120 sm:rounded-xl sm:p-6",
      )}
    >
      <form
        method="post"
        noValidate
        onSubmit={(event) => event.preventDefault()}
        className="flex flex-col gap-4"
      >
        <h2 id={id} ref={heading} tabIndex={-1} className="text-lg font-semibold wrap-anywhere">
          {title}
        </h2>
        {children}
        {buttons ? (
          <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">{buttons}</div>
        ) : null}
      </form>
    </dialog>
  );
}
