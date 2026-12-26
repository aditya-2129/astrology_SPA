import type { ReactNode, Ref } from "react";
import { CircleX, Info, TriangleAlert } from "lucide-react";
import { clsx } from "clsx";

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
      className={clsx(
        "flex gap-3 rounded-lg border p-3",
        type === "info" && "border-info bg-info-soft",
        type === "warning" && "border-warning bg-warning-soft",
        type === "error" && "border-danger bg-danger-soft",
      )}
    >
      <Icon
        size={18}
        aria-hidden
        className={clsx(
          "mt-1 shrink-0",
          type === "info" && "text-info",
          type === "warning" && "text-warning",
          type === "error" && "text-danger",
        )}
      />
      <div className="flex min-w-0 flex-col items-start gap-1">
        <p className="font-semibold wrap-anywhere">{title}</p>
        {children ? <div className="max-w-full wrap-anywhere">{children}</div> : null}
        {action ? <div className="mt-1 flex flex-wrap gap-2">{action}</div> : null}
      </div>
    </div>
  );
}

/** One line that says what was just done. Empty until then, so that it is read out. */
export function ShortMessage({ children }: { children: string }) {
  return (
    <p role="status" className={children ? "font-semibold text-success" : "sr-only"}>
      {children}
    </p>
  );
}
