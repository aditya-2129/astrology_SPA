/**
 * Request, response and error types for the admin API. No runtime import, safe for the browser.
 * The endpoint list is in docs/phase-04/admin-api.md.
 */

export const ADMIN_ERROR_STATUS = {
  invalid_request: 400,
  signin_failed: 401,
  code_invalid: 401,
  session_required: 401,
  mfa_required: 403,
  enrolment_closed: 403,
  forbidden: 403,
  fresh_auth_required: 403,
  bad_origin: 403,
  locked_setting: 403,
  fixed_off: 409,
  self_approval: 403,
  last_owner: 403,
  not_found: 404,
  stale: 409,
  idempotency_mismatch: 409,
  invalid_transition: 409,
  change_in_progress: 409,
  duplicate_code: 409,
  config_invalid: 422,
  limit: 422,
  throttled: 429,
  service_refused: 502,
  admin_unavailable: 503,
  unavailable: 503,
  unknown_outcome: 503,
} as const;

export type AdminErrorCode = keyof typeof ADMIN_ERROR_STATUS;

export type AdminResponse<T> =
  | { readonly ok: true; readonly data: T }
  | {
      readonly ok: false;
      readonly code: AdminErrorCode;
      readonly requestId: string;
      /** For `config_invalid`: the paths that were refused. */
      readonly fields?: readonly string[];
    };

/** Every request other than GET must carry this header with the value `1`. */
export const ADMIN_REQUEST_HEADER = "x-arthaveda-admin";

export type SignInNext = "verify" | "enrol";

export interface Me {
  readonly userId: string;
  readonly displayName: string;
  readonly roles: readonly string[];
  readonly capabilities: readonly string[];
  readonly via: "password" | "totp" | "recovery";
  readonly freshUntil: string | null;
  readonly idleExpiresAt: string;
  readonly absoluteExpiresAt: string;
  readonly recoveryCodesMissing: boolean;
  readonly simulated: boolean;
}

export type SelfApproval = "none" | "allowed" | "refused";

export interface ReleaseDifference {
  readonly kind: "setting" | "flag" | "language" | "provider" | "product" | "productVersion";
  readonly ref: string;
  readonly scope?: string;
  readonly scopeId?: string;
  /** Null when it is new, or when it is removed. */
  readonly before: unknown;
  readonly after: unknown;
}

export type ContentStatusName = "draft" | "ai_checked" | "approved" | "withdrawn";

/** One version of a rule or of a text in one language. Its words never change. */
export interface ContentVersion {
  readonly id: string;
  readonly version: number;
  readonly status: ContentStatusName;
  readonly rev: number;
  readonly checksum: string;
  /** Part of the active release. */
  readonly isLive: boolean;
  /** The sentence, or for a rule when it is shown, one line for each step. */
  readonly lines: readonly { readonly level: number; readonly text: string }[];
  /** For a rule: everything else that the approval covers, in plain words. */
  readonly facts: readonly string[];
  /** False: today's checks refuse it. It can only be withdrawn. */
  readonly isUsable: boolean;
  /** Only for the list of names. */
  readonly words: Readonly<Record<string, string>> | null;
  readonly sources: readonly {
    readonly work: string;
    readonly verses: readonly string[];
  }[];
  readonly sourcesDiffer: boolean;
  /** For a practice: what was changed against the source, and why it is safe. */
  readonly changed: string | null;
  readonly safety: string | null;
  readonly check: {
    readonly checkedOn: string;
    readonly note: string;
    readonly share: number | null;
  } | null;
  readonly ownerNote: string | null;
  readonly withdrawReason: string | null;
}

/** What is read together. Every list is newest first. */
export interface ContentCard {
  readonly key: string;
  readonly rule: readonly ContentVersion[];
  readonly en: readonly ContentVersion[];
  readonly hi: readonly ContentVersion[];
}

export interface ContentOverview {
  readonly activation: number;
  readonly releaseNumber: number | null;
  readonly publishedAt: string | null;
  readonly publishedByName: string | null;
  /** The release in use cannot be read, or no longer passes today's checks. Orders wait. */
  readonly isLiveBroken: boolean;
  readonly chapters: readonly {
    readonly key: string;
    readonly cards: readonly ContentCard[];
  }[];
}

export interface ContentPreview {
  readonly checksum: string;
  readonly expectedActivation: number;
  readonly rules: number;
  readonly texts: number;
  readonly added: readonly string[];
  readonly changed: readonly string[];
  readonly removed: readonly string[];
  /** Approved, but something that belongs to it is missing. */
  readonly waiting: readonly string[];
}

export interface ContentReleaseEntry {
  readonly activation: number;
  readonly kind: "publish" | "rollback";
  readonly releaseNumber: number;
  readonly actorName: string | null;
  readonly at: string;
}

/** The most rules and texts one approval may hold. */
export const MAX_APPROVALS = 45;
