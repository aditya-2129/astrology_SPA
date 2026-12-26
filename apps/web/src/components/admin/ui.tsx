"use client";

/** Parts of the admin screens. Those shared with customer pages are in components/ui. See docs/phase-04/design.md section 3. */
import { useId, type ReactNode } from "react";
import {
  Archive,
  CircleCheck,
  CircleOff,
  FlaskConical,
  Hourglass,
  Info,
  Lock,
  PencilLine,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { formatTime } from "@/lib/admin-text";
import { Field, type FieldProps } from "@/components/ui/field";

export { buttonClass } from "@/components/ui/button-class";
export { Button } from "@/components/ui/button";
export { Check, Field, FieldError, inputClass } from "@/components/ui/field";
export { Notice } from "@/components/ui/notice";
export { Dialog } from "@/components/ui/dialog";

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
              "absolute top-0.5 left-0.5 size-5.5 rounded-full border border-input bg-background transition-transform duration-100",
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
  handed_in: ["Waiting for approval", Hourglass, "bg-warning-soft text-warning"],
  for_sale: ["For sale", CircleCheck, "bg-success-soft text-success"],
  not_yet: ["Not on the website yet", CircleOff, "border border-neutral text-neutral"],
  paused: ["Paused", Hourglass, "bg-warning-soft text-warning"],
  ended: ["Ended", Archive, "bg-neutral-soft text-neutral"],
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
