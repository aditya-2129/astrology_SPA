/**
 * Separate contract additions for Phase 15 section 6: customer progress projection and one-use
 * second-device read-only transfer. No runtime imports, safe for the browser.
 */
import type { OrderView } from "./contract.ts";

/** How long a one-use second-device reference remains redeemable (also capped by parent expiry). */
export const TRANSFER_TTL_SECONDS = 10 * 60;

/** Maximum lifetime of a derived read-only second-device cookie (also capped by parent expiry). */
export const READ_ONLY_ACCESS_SECONDS = 24 * 60 * 60;

/** Automatic status refresh schedule in seconds while the tab is visible. */
export const STATUS_REFRESH_SECONDS = [5, 10, 20, 40] as const;

/** Lower-bounded and upper-bounded delay accepted from a server retry hint. */
export const MAX_RETRY_BACKOFF_SECONDS = 3_600;

/**
 * Format of a one-use private reference: 256-bit random hex secret, dot, AES-GCM sealed envelope.
 * Passed only in same-origin POST bodies, never in URLs or persistent browser storage.
 */
export const TRANSFER_REFERENCE_PATTERN = /^[0-9a-f]{64}\.[A-Za-z0-9_-]{40,512}$/;

/**
 * Customer-safe progress stage. Distinguishes PDF rendering and scheduled automatic retries from
 * ordinary processing without exposing job keys, providers, raw errors or internal review reasons.
 */
export type ProgressDetail =
  | "queued"
  | "processing"
  | "rendering"
  | "retry_scheduled"
  | "review_hold"
  | "completed"
  | "failed"
  | "cancelled"
  | "expired";

/** Which authority opened this order. */
export type OrderViewerAccess = "owner" | "read_only";

/** Actions the current viewer is permitted to perform on this order. */
export type OrderAction =
  "cancel" | "forget" | "transfer" | "clear_device" | "read_report" | "download_pdf";

/** Read-only customer projection of order progress and allowed actions. */
export interface OrderProgress {
  readonly stage: ProgressDetail;
  /** Seconds until the next scheduled automatic retry, when known and in the future. */
  readonly retryAfterSeconds: number | null;
  /** Whether a verified PDF is currently available to download. */
  readonly pdfAvailable: boolean;
  /** Whether the browser should automatically refresh while the page is visible. */
  readonly canRefreshAutomatically: boolean;
  readonly access: OrderViewerAccess;
  readonly allowedActions: readonly OrderAction[];
  /** ISO instant when this browser's access expires. */
  readonly expiresAt: string;
}

/** Order view extended with the customer-safe progress projection. */
export interface OrderViewWithProgress extends OrderView {
  readonly progress: OrderProgress;
}

/** Returned once after explicit owner confirmation. Never logged or stored in plaintext. */
export interface TransferIssueResult {
  readonly reference: string;
  readonly expiresAt: string;
}

/** Body sent via same-origin POST to exchange a one-use reference for a read-only cookie. */
export interface TransferRedeemBody {
  readonly reference: string;
}

/** Public reference of the newly issued read-only second-device session. */
export interface TransferRedeemResult {
  readonly ref: string;
  readonly expiresAt: string;
}

/** Returned when a second device clears its own read-only cookie. */
export type TransferClearResult = Record<string, never>;
