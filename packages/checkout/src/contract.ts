/**
 * Request, response and error types for guest orders. No runtime import, safe for the browser.
 * See docs/phase-05/implementation-plan.md section 12.
 */
import type { ChartDrawing, ReportView, ShownNotice } from "@arthaveda/core";

export * from "./transfer-contract.ts";
export const CHECKOUT_ERROR_STATUS = {
  invalid_request: 400,
  invalid_details: 400,
  bad_origin: 403,
  /** The same answer for a missing, expired, revoked or foreign order. */
  /** Only for someone who may open the order. */
  no_report: 409,
  /** The report is there, but its PDF cannot be given out now. */
  no_pdf: 409,
  order_unavailable: 404,
  product_unavailable: 404,
  checkout_expired: 409,
  already_ordered: 409,
  notice_changed: 409,
  price_changed: 409,
  offer_changed: 409,
  too_late: 409,
  too_many_orders_here: 409,
  busy: 429,
  ordering_paused: 503,
  unavailable: 503,
  unknown_outcome: 503,
} as const;

export type CheckoutErrorCode = keyof typeof CHECKOUT_ERROR_STATUS;

export type DetailField =
  | "relation"
  | "buyerName"
  | "subjectName"
  | "phone"
  | "email"
  | "birthDate"
  | "timePrecision"
  | "birthTime"
  | "timeMargin"
  | "clock"
  | "place"
  | "language"
  | "agreement";

export type DetailProblem =
  | "missing"
  /** The name has letters that the PDF cannot show. */
  | "letters_unknown"
  | "phone_invalid"
  | "phone_country"
  | "date_invalid"
  | "under_age"
  /** This report cannot be made without a birth time. */
  | "time_needed"
  /** More than one sign may have been rising. */
  | "margin_too_wide"
  /** One minute decides which sign was rising. */
  | "rising_on_border"
  /** The clocks went back, so the time came twice. */
  | "clock_twice"
  /** The clocks went forward, so there was no such time. */
  | "clock_never";

/** Field names and codes only, never what was typed. */
export type DetailProblems = Partial<Record<DetailField, DetailProblem>>;

export type CheckoutResponse<T> =
  | { readonly ok: true; readonly data: T }
  | {
      readonly ok: false;
      readonly code: CheckoutErrorCode;
      readonly requestId: string;
      readonly fields?: DetailProblems;
    };

/** Every request other than GET must carry this header with the value `1`. */
export const CHECKOUT_REQUEST_HEADER = "x-arthaveda-order";

/** A field people never see. Anything in it means a simple bot. */
export const TRAP_FIELD = "website";

export type RelationName = "self" | "spouse" | "child" | "parent" | "sibling" | "other";
export type TimeMarginName = 5 | 15 | 30 | 60;
export type ClockChoiceName = "first" | "second" | "unknown";
export type TimePrecisionName = "exact" | "approximate" | "unknown";

export type FormFieldKeyName =
  | "relation"
  | "buyer_name"
  | "subject_name"
  | "phone"
  | "birth_date"
  | "time_precision"
  | "birth_time"
  | "time_margin"
  | "birth_place"
  | "clock"
  | "language"
  | "delivery_whatsapp"
  | "delivery_email"
  | "email"
  | "profile_saving";

export type FormFieldTypeName =
  "choice" | "text" | "phone" | "date" | "time" | "town" | "checkbox" | "email";

export type FormConditionName =
  | "always"
  | "relation_not_self"
  | "time_known"
  | "time_approximate"
  | "clock_ambiguous"
  | "email_offered"
  | "email_opted_in";

export interface OfferFormField {
  readonly key: FormFieldKeyName;
  readonly type: FormFieldTypeName;
  readonly labelKey: string;
  readonly required: boolean;
  readonly when: FormConditionName;
  readonly dependsOn: readonly FormFieldKeyName[];
  readonly options?: readonly (string | number)[];
}

export interface OfferForm {
  readonly schema: 1 | 2;
  readonly fields: readonly OfferFormField[];
}

export type Notice = ShownNotice;

/** Everything the order form needs. */
export interface Offer {
  readonly slug: string;
  readonly productName: string;
  /** In paise, asked for live. Null: nobody has decided on a price. */
  readonly priceMinor: number | null;
  readonly languages: readonly { readonly code: string; readonly name: string }[];
  readonly emailOffered: boolean;
  /** What the form of this report asks for. */
  readonly time: {
    readonly precisions: readonly TimePrecisionName[];
    readonly margins: readonly TimeMarginName[];
  };
  /** Small public description of the published form version. */
  readonly form: OfferForm;
  /** Opaque server-authenticated fingerprint per report language. */
  readonly fingerprints: Readonly<Record<string, string>>;
  readonly notice: Notice;
  readonly simulated: boolean;
}

export interface StartBody {
  readonly product: string;
  readonly language: string;
  readonly noticeLanguage: "en" | "hi";
  readonly offer: string;
  readonly replace?: string;
}

export interface RecentOrder {
  readonly ref: string;
  readonly orderNumber: string;
}

export interface StartResult {
  readonly ref: string;
  readonly submitBy: string;
  /** An order for the same report from this browser in the last 24 hours. */
  readonly recent: RecentOrder | null;
}

export interface TownMatch {
  readonly id: string;
  readonly label: string;
}

/** Best match first. None is ever chosen for the customer. */
export interface PlacesResult {
  readonly towns: readonly TownMatch[];
}

export interface BirthBody {
  readonly birthDate: string;
  readonly timePrecision: TimePrecisionName;
  readonly birthTime?: string;
  /** For a rough time: how far it may be off. */
  readonly marginMinutes?: TimeMarginName;
  /** From the town list. Coordinates and the time zone are never taken from a browser. */
  readonly placeId: string;
  /** Only after the server asked which of two equal times it was. */
  readonly clock?: ClockChoiceName;
}

export interface BirthCheck {
  readonly place: string;
  readonly offsetSeconds: number;
  /** The records about that clock time are weak, so a person looks first. */
  readonly needsCheck: boolean;
  readonly leftOut: readonly ("strengths" | "day_parts" | "changing")[];
}

export interface SubmitBody {
  readonly ref: string;
  readonly language: string;
  readonly noticeVersion: string;
  /** The price on the screen, in paise. Null: the page said that none has been decided. */
  readonly priceMinor: number | null;
  /** Server-authenticated fingerprint of the reviewed offer. Required on every fresh submit. */
  readonly offer?: string;
  readonly buyer: { readonly name: string; readonly phone: string; readonly email?: string };
  readonly subject: BirthBody & { readonly relation: RelationName; readonly name?: string };
  readonly choices: {
    readonly data_processing: boolean;
    readonly delivery_whatsapp: boolean;
    /** Left out when email was not offered. */
    readonly delivery_email?: boolean;
    readonly profile_saving: boolean;
  };
  readonly website?: string;
}

export type OrderStage =
  "received" | "preparing" | "checking" | "almost_done" | "finished" | "problem" | "cancelled";

export interface SubmitResult {
  readonly ref: string;
  readonly orderNumber: string;
  readonly status: OrderStage;
}

/** No name, number or birth details. */
export interface OrderView {
  readonly orderNumber: string;
  readonly product: string;
  readonly language: string;
  readonly placedAt: string;
  readonly status: OrderStage;
  readonly canCancel: boolean;
  readonly hasReport: boolean;
}

/** The person's own finished report, with whose chart it is. */
export interface CustomerReport {
  readonly orderNumber: string;
  readonly subject: {
    readonly name: string;
    readonly birthDate: string;
    readonly birthTime: string | null;
    /** How far a rough time may be off. */
    readonly marginMinutes: number | null;
    readonly place: string | null;
  };
  readonly report: ReportView;
  /** Null: the table of the planets is enough. */
  readonly chart: ChartDrawing | null;
  /** Null: it can be read on this page only. */
  readonly pdf: { readonly pages: number; readonly sizeBytes: number } | null;
}
