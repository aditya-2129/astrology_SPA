/**
 * Request, response and error types for the admin API. No runtime import, safe for the browser.
 * The endpoint list is in docs/phase-04/admin-api.md.
 */
import type { ReportView, SitePage } from "@arthaveda/core";

/** Types only, so a screen can use them without the code behind them. */
export type { Field as SiteField, OwnerPart, SiteFinding, SitePage } from "@arthaveda/core";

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
  /** Policies, notices, contact details, prices and pages without approval. */
  owner_only: 403,
  not_found: 404,
  stale: 409,
  idempotency_mismatch: 409,
  invalid_transition: 409,
  change_in_progress: 409,
  duplicate_code: 409,
  /** The checks found something, so nobody can approve this report. */
  report_blocked: 409,
  /** Nothing is published that a new version could be made with. */
  nothing_published: 409,
  /** The website would have no pages. The owner has to say so expressly. */
  no_pages: 409,
  config_invalid: 422,
  /** The checks of the website found something that stops the publication. */
  site_problems: 422,
  /** Form, call plan, report or PDF template is missing. */
  product_incomplete: 422,
  limit: 422,
  throttled: 429,
  service_refused: 502,
  admin_unavailable: 503,
  /** This website has no key for saved reports. */
  reports_closed: 503,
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

export type SiteStatus = "draft" | "in_review" | "published" | "retired";
export interface SitePageVersion {
  readonly version: number;
  /** "published": the owner approved the words. Visitors see it only when `isLive`. */
  readonly status: SiteStatus;
  readonly rev: number;
  readonly isLive: boolean;
  readonly updatedAt: string | null;
  readonly authorName: string | null;
}
export interface SitePageEntry {
  readonly key: string;
  readonly type: string;
  readonly isNotice: boolean;
  /** Null: visitors do not see it. */
  readonly liveVersion: number | null;
  readonly newest: SitePageVersion | null;
  /** The newest one that was handed in and is not on the website. A release can take it. */
  readonly waiting: SitePageVersion | null;
  readonly isDamaged: boolean;
}
export interface SitePageList {
  readonly pages: readonly SitePageEntry[];
  /** Categories that a link can lead to. */
  readonly topics: readonly { readonly slug: string; readonly name: string }[];
}
export interface SitePageDetail {
  readonly key: string;
  readonly type: string;
  readonly versions: readonly SitePageVersion[];
  /** The version that was asked for, or the newest one. */
  readonly shown: {
    readonly version: number;
    readonly status: SiteStatus;
    readonly rev: number;
    readonly words: { readonly en: SitePage; readonly hi: SitePage };
    readonly checksums: { readonly en: string; readonly hi: string };
  } | null;
  readonly may: { readonly write: boolean; readonly approve: boolean };
}

export interface CatalogueView {
  /** The highest price that the settings allow. */
  readonly maxPriceMinor: number;
  readonly products: readonly {
    readonly id: string;
    readonly slug: string;
    readonly kind: string;
    readonly status: string;
    readonly categoryId: string | null;
    readonly sortOrder: number;
    readonly rev: number;
    readonly liveVersionId: string | null;
    /** Its category or place in the list differs from the active release. */
    readonly isChanged: boolean;
    readonly versions: readonly {
      readonly id: string;
      readonly version: number;
      readonly status: string;
      readonly priceMinor: number;
      readonly currency: string;
      readonly languageCodes: readonly string[];
      readonly report: string;
      /** What it was made with, to start the next version from. */
      readonly definitions: {
        readonly formDefinitionId: string;
        readonly calculationPlanId: string;
        readonly reportDefinitionId: string;
        readonly pdfTemplateId: string;
      };
    }[];
  }[];
  readonly categories: readonly {
    readonly id: string;
    readonly slug: string;
    readonly labels: { readonly en: string; readonly hi: string };
    readonly status: string;
    readonly sortOrder: number;
    readonly rev: number;
    readonly isLive: boolean;
    /** Its names or its place differ from the active release. */
    readonly isChanged: boolean;
  }[];
  /** Complete sets that a product version can be made with. */
  readonly definitions: readonly DefinitionChoice[];
}
export interface DefinitionChoice {
  readonly kind: "form" | "plan" | "report" | "pdf";
  readonly id: string;
  readonly key: string;
  readonly version: number;
  readonly status: string;
}

export type SelfApproval = "none" | "allowed" | "refused";

export interface ReleaseDifference {
  readonly kind:
    | "setting"
    | "flag"
    | "language"
    | "provider"
    | "product"
    | "productVersion"
    | "category"
    | "page";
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

export interface ReportReason {
  readonly code: string;
  readonly meaning: string;
  readonly next: string;
}

/** One order in the list of reports. No name, number or birth detail. */
export interface ReportEntry {
  readonly orderId: string;
  readonly orderNumber: string;
  readonly language: string;
  readonly isMadeUp: boolean;
  /** `preparing`: a new version is being made. */
  readonly state: "preparing" | "waiting" | "approved" | "delivered";
  readonly reason: ReportReason | null;
  readonly hasReport: boolean;
  readonly since: string;
  /** The day an order that waits is closed by the clean-up. */
  readonly closesOn: string;
}
export interface ReportList {
  readonly waiting: readonly ReportEntry[];
  readonly others: readonly ReportEntry[];
  /** There are more waiting orders than one page shows. */
  readonly isCut: boolean;
}

export interface ReportDecision {
  readonly revision: number;
  readonly decision: "approved" | "rejected";
  readonly by: string | null;
  readonly at: string;
  readonly note: string | null;
}
export interface ReportVersion {
  readonly revision: number;
  readonly state: "waiting" | "approved" | "delivered" | "kept_back" | "replaced";
  readonly isPresent: boolean;
}
export interface ReportDetail {
  readonly order: ReportEntry;
  /** Newest first. Empty: the order waits without a report. */
  readonly versions: readonly ReportVersion[];
  readonly shown: {
    readonly revision: number;
    readonly state: ReportVersion["state"];
    readonly isPresent: boolean;
    /** Null: it cannot be opened. */
    readonly view: ReportView | null;
    /** Nobody can approve it with one of these. */
    readonly blocked: readonly ReportReason[];
    /** Why a person should look. */
    readonly review: readonly ReportReason[];
    readonly createdAt: string | null;
    readonly statements: number;
    readonly costMicros: number;
    readonly calls: number;
    readonly textsRelease: number | null;
    readonly chaptersVersion: number | null;
    /** Null: this version has no saved PDF. */
    readonly pdf: { readonly pages: number; readonly sizeBytes: number } | null;
    readonly isPdfBeingMade: boolean;
  } | null;
  readonly decisions: readonly ReportDecision[];
  readonly may: {
    readonly approve: boolean;
    readonly reject: boolean;
    /** The newest version, which a new one comes after. Null: no new version is possible. */
    readonly remakeAfter: number | null;
    /** Of a finished order, from the saved report. */
    readonly remakePdf: boolean;
  };
}
