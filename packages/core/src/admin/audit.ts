/**
 * Audit action codes and the rule for what a detail may hold.
 * See docs/phase-04/implementation-plan.md section 6.
 */
import { AppError } from "../errors.ts";

/**
 * A change that was refused or did not go through is `<action>.refused`. It has its own code, so
 * a count or search for the change itself never takes an attempt for it.
 */
export const AUDIT_ACTION_GROUPS = Object.freeze({
  signin: [
    "signin.mfa.refused",
    "signin.recovery.refused",
    "signin.password",
    "signin.mfa",
    "signin.recovery",
    "signin.throttled",
    "session.confirmed",
    "session.signed_out",
    "session.others_signed_out",
    // Whether the identity service also ended its own sessions, once admin access had ended here.
    "session.service_ended",
  ],
  mfa: [
    "mfa.enrolment_opened",
    "mfa.enrolled",
    "mfa.recovery_codes_created",
    "mfa.recovery_codes_replaced",
    "mfa.authenticator_removed",
    "mfa.enrolled.refused",
    "mfa.recovery_codes_replaced.refused",
    "mfa.authenticator_removed.refused",
  ],
  access: ["access.denied"],
  members: [
    "member.provisioned",
    "member.provisioned.requested",
    "member.role_changed",
    "member.role_changed.requested",
    "member.removed",
    "member.removed.requested",
    "member.signed_out",
    "member.signed_out.requested",
    "member.reconciled",
    "member.role_changed.refused",
    "member.removed.refused",
    "member.signed_out.refused",
    "member.reconciled.refused",
  ],
  configuration: [
    "config.draft_created.refused",
    "config.draft_updated.refused",
    "config.submitted.refused",
    "config.published.refused",
    "config.rolled_back.refused",
    "config.retired.refused",
    "flag.changed.refused",
    "language.changed.refused",
    "provider.changed.refused",
    "config.draft_created",
    "config.draft_updated",
    "config.submitted",
    "config.published",
    "config.rolled_back",
    "config.retired",
    "flag.changed",
    "language.changed",
    "provider.changed",
  ],
  // Rules and texts of the report.
  content: [
    "content.approved",
    "content.sent_back",
    "content.published",
    "content.rolled_back",
    "content.withdrawn",
    "content.approved.refused",
    "content.sent_back.refused",
    "content.published.refused",
    "content.rolled_back.refused",
    "content.withdrawn.refused",
  ],
  // The words of the public pages and of the notices.
  pages: [
    "page.draft_created",
    "page.draft_updated",
    "page.submitted",
    "page.approved",
    "page.retired",
    "page.draft_created.refused",
    "page.draft_updated.refused",
    "page.submitted.refused",
    "page.approved.refused",
    "page.retired.refused",
  ],
  catalogue: [
    "product.created",
    "product.changed",
    "product.status_changed",
    "product.version_created",
    "category.created",
    "category.changed",
    "product.created.refused",
    "product.changed.refused",
    "product.status_changed.refused",
    "product.version_created.refused",
    "category.created.refused",
    "category.changed.refused",
  ],
  // The form, call plan and chapters of a product.
  definitions: ["definition.published", "definition.retired"],
  // Saved reports: who opened one, and what was decided.
  reports: [
    "report.opened",
    "report.approved",
    "report.rejected",
    "report.remade",
    "report.pdf_opened",
    "report.pdf_remade",
    "report.pdf_remade.refused",
    "report.approved.refused",
    "report.rejected.refused",
    "report.remade.refused",
  ],
  orders: [
    "order.cancelled_by_guest",
    // A person let a held calculation continue.
    "order.calculation_released",
    // A person corrected birth details or confirmed a time offset.
    "order.birth_corrected",
    "customer.erased",
    "retention.run",
  ],
  accounts: [
    "account.created",
    "account.signed_in",
    "account.signed_out_everywhere",
    "account.recovered",
    "account.recovery_code_replaced",
    "account.number_change_requested",
    "account.number_change_stopped",
    "account.number_changed",
    "account.browser_remembered",
    "account.browsers_forgotten",
    "account.order_linked",
    "account.order_removed",
    "account.deleted",
    "account.retention_run",
  ],
} as const);

export type AuditGroup = keyof typeof AUDIT_ACTION_GROUPS;
export type AuditAction = (typeof AUDIT_ACTION_GROUPS)[AuditGroup][number];

export const AUDIT_ACTIONS: readonly AuditAction[] = Object.freeze(
  Object.values(AUDIT_ACTION_GROUPS).flat(),
);

export const AUDIT_DETAIL_KEYS = [
  "settingKey",
  "scope",
  "scopeId",
  "version",
  "rev",
  "activation",
  "releaseNumber",
  "checksum",
  "fields",
  "fromRoles",
  "toRoles",
  "capability",
  "reason",
  "selfApproved",
  "via",
  "requestHash",
  // Counts of a clean-up run.
  "closed",
  "erased",
  "unlinked",
  "waiting",
  "challenges",
  "access",
  "accounts",
  // Saved calculation answers emptied when their time ended.
  "answers",
  // Saved reports emptied in the same way.
  "reports",
  // Files that were left over, and files that belong to nothing.
  "files",
  "strays",
  // A rule or text of the report, and how many were approved together.
  "contentKey",
  "language",
  "items",
  // Which correction of the birth details of an order it was.
  "revision",
  // A page or notice, and the address and new state of a product.
  "pageKey",
  "slug",
  "status",
] as const;

export type AuditDetailKey = (typeof AUDIT_DETAIL_KEYS)[number];
export type AuditDetailValue = number | boolean | string | readonly string[];
export type AuditDetail = Partial<Readonly<Record<AuditDetailKey, AuditDetailValue>>>;

const CODE = /^[A-Za-z0-9_.:*-]{1,64}$/;
const MAX_LIST = 20;
/** Versions and activation numbers never get near this. Phone numbers are above it. */
const MAX_INTEGER = 999_999_999;

/** Six or more digits with only separators: a one-time code, phone number or address. */
function looksPersonal(value: string): boolean {
  if (/^[0-9.:*_-]+$/.test(value) && value.replace(/[^0-9]/g, "").length >= 6) return true;
  if (/(^|[^0-9])(\d{1,3}\.){3}\d{1,3}($|[^0-9])/.test(value)) return true;
  return /^[0-9a-f]*:[0-9a-f]*:[0-9a-f:]*$/i.test(value);
}

export function isAuditCode(value: unknown): value is string {
  return typeof value === "string" && CODE.test(value) && !looksPersonal(value);
}

/** The message never repeats what was refused. */
function rejected(): AppError {
  return new AppError("invalid", "Audit detail was refused", "audit_detail_rejected");
}

/**
 * Accepts only the listed keys holding integers, booleans, safe codes or short lists of codes.
 * Anything else is refused, not cleaned.
 */
export function parseAuditDetail(input: unknown): AuditDetail {
  if (input === null || typeof input !== "object") throw rejected();
  const proto = Object.getPrototypeOf(input);
  if (proto !== Object.prototype && proto !== null) throw rejected();
  const out: Partial<Record<AuditDetailKey, AuditDetailValue>> = {};
  for (const [key, value] of Object.entries(input)) {
    if (!(AUDIT_DETAIL_KEYS as readonly string[]).includes(key)) throw rejected();
    const ok =
      typeof value === "boolean" ||
      (typeof value === "number" && Number.isInteger(value) && Math.abs(value) <= MAX_INTEGER) ||
      isAuditCode(value) ||
      (Array.isArray(value) && value.length <= MAX_LIST && value.every(isAuditCode));
    if (!ok) throw rejected();
    out[key as AuditDetailKey] = (Array.isArray(value) ? [...value] : value) as AuditDetailValue;
  }
  return out;
}
