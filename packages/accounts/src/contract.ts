/**
 * Request, response and error types for customer accounts. No runtime import, safe for the browser.
 * See docs/phase-06/implementation-plan.md section 10 and design.md.
 */
import type {
  Notice,
  OrderStage,
  TimeMarginName,
  TimePrecisionName,
  TownMatch,
} from "@arthaveda/checkout/contract";

export const ACCOUNT_ERROR_STATUS = {
  invalid_request: 400,
  phone_invalid: 400,
  phone_country: 400,
  agreement_missing: 400,
  code_wrong: 400,
  signed_out: 401,
  bad_origin: 403,
  recent_needed: 403,
  /** The same answer for a missing, foreign, ended or used-up sign-in. */
  signin_ended: 409,
  notice_changed: 409,
  /** The same answer whatever the reason. */
  order_refused: 409,
  too_many_orders: 409,
  /** The same for an order of somebody else and one that does not exist. */
  order_unavailable: 404,
  /** The same for a missing, expired, withdrawn, revoked, foreign or changed profile selection. */
  profile_unavailable: 404,
  no_report: 409,
  no_pdf: 409,
  busy: 429,
  unavailable: 503,
  unknown_outcome: 503,
} as const;

export type AccountErrorCode = keyof typeof ACCOUNT_ERROR_STATUS;

export type AccountResponse<T> =
  | { readonly ok: true; readonly data: T }
  | { readonly ok: false; readonly code: AccountErrorCode; readonly requestId: string };

/** Every request other than GET must carry this header with the value `1`. */
export const ACCOUNT_REQUEST_HEADER = "x-arthaveda-account";

/** Why a sign-in stopped before it was finished. */
export type SignInStop = "expired" | "other_number" | "forwarded" | "no_number" | "too_many_tries";

export type SignInPurpose = "sign_in" | "change_number";

/** Dark modules as one SVG path. The quiet zone is part of `size`. */
export interface QrCode {
  readonly size: number;
  readonly path: string;
}

export type SignInView =
  | { readonly step: "number" }
  | {
      readonly step: "send";
      readonly purpose: SignInPurpose;
      readonly message: string;
      /** Opens WhatsApp with the text filled in. Null in the simulator. */
      readonly link: string | null;
      readonly businessNumber: string;
      readonly qr: QrCode;
      readonly endsAt: string;
      readonly ending: string;
    }
  | {
      readonly step: "confirm";
      readonly purpose: SignInPurpose;
      readonly endsAt: string;
      readonly ending: string;
    }
  | { readonly step: "stopped"; readonly purpose: SignInPurpose; readonly reason: SignInStop };

export type SignInStatus =
  | { readonly state: "none" | "waiting" | "verified" }
  | { readonly state: "stopped"; readonly reason: SignInStop };

export type FinishResult =
  | { readonly next: "account" }
  /** The same for everyone whose browser is not remembered. */
  | { readonly next: "choose" }
  | { readonly next: "recovery_code"; readonly code: string }
  | { readonly next: "waiting"; readonly opensAt: string };

export type FinishBody =
  | { readonly choice: "continue" }
  | { readonly choice: "new"; readonly noticeVersion: string; readonly agree: true };

export interface AccountOrder {
  readonly id: string;
  readonly orderNumber: string;
  readonly product: string;
  readonly placedAt: string;
  readonly status: OrderStage;
  readonly hasReport: boolean;
}

/** No name, full number or birth detail. */
export interface AccountView {
  readonly ending: string;
  readonly orders: readonly AccountOrder[];
  readonly sessions: readonly {
    readonly label: string;
    readonly startedAt: string;
    readonly current: boolean;
  }[];
  readonly remembered: boolean;
  readonly otherBrowsers: number;
  readonly hasRecoveryCode: boolean;
  /** Someone used the recovery code with another number. */
  readonly numberChangesAt: string | null;
  /** Signed in within the last 10 minutes. */
  readonly recent: boolean;
}

export interface SignInPageData {
  readonly view: SignInView;
  /** Null: none is published, so no new account can be created. Signing in still works. */
  readonly notice: Notice | null;
  readonly signedIn: boolean;
}

/** One eligible linked self order shown in the picker. Order number and date only. */
export interface ReusableProfileOption {
  /** Short-lived opaque handle bound to this session, order and birth revision. */
  readonly selection: string;
  readonly orderNumber: string;
  readonly placedAt: string;
}

export interface ReusableProfilesList {
  readonly profiles: readonly ReusableProfileOption[];
}

export interface ProfileSelectBody {
  readonly selection: string;
  /** Optional product slug so the server checks that product's supported time options. */
  readonly product?: string;
}

export type ProfileCorrection =
  "buyerName" | "birthDate" | "timePrecision" | "birthTime" | "timeMargin" | "place";

/**
 * Editable prefill copy from an eligible linked self order. Never includes contact details,
 * agreements, coordinates, offsets, or profile/order/account identifiers.
 */
export interface ReusableProfilePrefill {
  readonly relation: "self";
  readonly name: string;
  readonly birthDate: string;
  readonly timePrecision: TimePrecisionName;
  readonly birthTime?: string;
  readonly marginMinutes?: TimeMarginName;
  /** Freshly resolved from the current town list. Null when obsolete or unavailable. */
  readonly town: TownMatch | null;
  readonly needsCorrection: readonly ProfileCorrection[];
}
