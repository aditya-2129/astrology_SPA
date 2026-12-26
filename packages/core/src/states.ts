import { AppError } from "./errors.ts";

export type JobStatus =
  "queued" | "leased" | "retry_wait" | "review_hold" | "succeeded" | "failed" | "cancelled";

export type OrderStatus =
  | "submitted"
  | "validated"
  | "queued"
  | "processing"
  | "review_hold"
  | "report_ready"
  | "delivery_pending"
  | "completed"
  | "failed"
  | "cancelled";

export const JOB_TRANSITIONS: Record<JobStatus, readonly JobStatus[]> = {
  queued: ["leased", "cancelled"],
  leased: ["leased", "succeeded", "retry_wait", "review_hold", "failed"],
  retry_wait: ["leased", "cancelled"],
  review_hold: ["queued", "failed", "cancelled"],
  succeeded: [],
  failed: [],
  cancelled: [],
};

export const ORDER_TRANSITIONS: Record<OrderStatus, readonly OrderStatus[]> = {
  submitted: ["validated", "failed", "cancelled"],
  validated: ["queued", "failed", "cancelled"],
  queued: ["processing", "review_hold", "failed", "cancelled"],
  processing: ["report_ready", "review_hold", "failed", "cancelled"],
  // On to `report_ready` or `delivery_pending` only through the approval of a saved report.
  review_hold: ["queued", "processing", "report_ready", "delivery_pending", "failed", "cancelled"],
  // Its PDF is being made.
  report_ready: ["queued", "delivery_pending", "review_hold", "failed", "cancelled"],
  // Back to `queued` only for a new version of the report.
  delivery_pending: ["queued", "completed", "review_hold", "failed", "cancelled"],
  completed: [],
  failed: [],
  cancelled: [],
};

export function canTransitionJob(from: JobStatus, to: JobStatus): boolean {
  return JOB_TRANSITIONS[from].includes(to);
}

export function assertJobTransition(from: JobStatus, to: JobStatus): void {
  if (!canTransitionJob(from, to)) {
    throw new AppError("invalid_transition", `Invalid job transition ${from} -> ${to}`);
  }
}

export function canTransitionOrder(from: OrderStatus, to: OrderStatus): boolean {
  return ORDER_TRANSITIONS[from].includes(to);
}

export function assertOrderTransition(from: OrderStatus, to: OrderStatus): void {
  if (!canTransitionOrder(from, to)) {
    throw new AppError("invalid_transition", `Invalid order transition ${from} -> ${to}`);
  }
}

export const TERMINAL_JOB_STATUSES: ReadonlySet<JobStatus> = new Set([
  "succeeded",
  "failed",
  "cancelled",
]);
