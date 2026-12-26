/**
 * Audit rows for refused changes. One table says which refusals of which endpoint are recorded;
 * what it leaves out, and why, is in docs/phase-04/implementation-plan.md section 6.
 *
 * Nothing sent in the request reaches a row: a row names only things that already exist.
 */
import {
  canonicalJson,
  getConfigKey,
  isPlainObject,
  pageTypeOf,
  rowIdFrom,
  type AuditAction,
} from "@arthaveda/core";
import {
  flagRowId,
  languageRowId,
  listControls,
  providerRowId,
  readRevision,
  scopedStore,
} from "@arthaveda/database";
import type { AdminErrorCode } from "./contract.ts";
import { isAudited, toAdminError } from "./errors.ts";
import type { AdminRequest } from "./guard.ts";
import { ROW_ID } from "./input.ts";
import type { AdminRouteName } from "./routes.ts";
import { auditOf, configStore, membersOf } from "./runtime.ts";
import { contentOf } from "./services/content.ts";

type Target =
  | "setting"
  | "release"
  | "flag"
  | "language"
  | "provider"
  | "member"
  | "user"
  | "content"
  | "content-release"
  | "order"
  | "page"
  | "product"
  | "category";

/** The changes that have a `.refused` code. */
type Attempted = AuditAction extends infer A
  ? A extends `${infer Base}.refused`
    ? Base
    : never
  : never;

interface Rule {
  readonly action: Attempted;
  readonly target: Target;
  readonly codes: readonly AdminErrorCode[];
}

/** Rules that stop someone, as opposed to a change that could not be completed. */
const DENIALS: readonly AdminErrorCode[] = [
  "forbidden",
  "fresh_auth_required",
  "locked_setting",
  "fixed_off",
  "self_approval",
  "last_owner",
  "enrolment_closed",
  "owner_only",
];

const DRAFT: readonly AdminErrorCode[] = ["forbidden", "locked_setting"];
const LIVE: readonly AdminErrorCode[] = [
  ...DRAFT,
  "fixed_off",
  "fresh_auth_required",
  "not_found",
  "stale",
  "invalid_transition",
  "idempotency_mismatch",
  "config_invalid",
  "limit",
  "owner_only",
  "no_pages",
  "site_problems",
  "product_incomplete",
];
const REPORT: readonly AdminErrorCode[] = [
  "forbidden",
  "fresh_auth_required",
  "not_found",
  "stale",
  "invalid_transition",
  "report_blocked",
  "nothing_published",
];
const PUBLICATION: readonly AdminErrorCode[] = [...LIVE, "self_approval"];
const MEMBER: readonly AdminErrorCode[] = [
  "forbidden",
  "fresh_auth_required",
  "last_owner",
  "not_found",
  "stale",
  "idempotency_mismatch",
  "change_in_progress",
];
const SECOND_FACTOR: readonly AdminErrorCode[] = [
  "fresh_auth_required",
  "enrolment_closed",
  "service_refused",
];

const rule = (action: Attempted, target: Target, codes: readonly AdminErrorCode[]): Rule => ({
  action,
  target,
  codes,
});

function ruleFor(route: AdminRouteName, body: unknown): Rule | null {
  switch (route) {
    case "POST settings/drafts":
      return rule("config.draft_created", "setting", DRAFT);
    case "PATCH settings/drafts/[id]":
      return rule("config.draft_updated", "setting", DRAFT);
    case "POST settings/drafts/[id]/submit":
      return rule("config.submitted", "setting", DRAFT);
    case "POST releases/publish":
      return rule("config.published", "release", PUBLICATION);
    case "POST releases/rollback":
      return rule("config.rolled_back", "release", PUBLICATION);
    case "POST settings/revisions/[id]/retire":
      return rule("config.retired", "setting", LIVE);
    case "POST content/approve":
      return rule("content.approved", "content", LIVE);
    case "POST content/items/[id]/send-back":
      return rule("content.sent_back", "content", LIVE);
    case "POST content/items/[id]/withdraw":
      return rule("content.withdrawn", "content", LIVE);
    case "POST content/publish":
      return rule("content.published", "content-release", LIVE);
    case "POST content/rollback":
      return rule("content.rolled_back", "content-release", LIVE);
    case "POST reports/[id]/decide": {
      const isApproval = isPlainObject(body) && body.decision === "approved";
      return rule(isApproval ? "report.approved" : "report.rejected", "order", REPORT);
    }
    case "POST reports/[id]/remake":
      return rule("report.remade", "order", REPORT);
    case "POST reports/[id]/pdf":
      return rule("report.pdf_remade", "order", REPORT);
    case "POST pages":
      return rule("page.draft_created", "page", DRAFT);
    case "PATCH pages/[id]":
      return rule("page.draft_updated", "page", DRAFT);
    case "POST pages/[id]/submit":
      return rule("page.submitted", "page", LIVE);
    case "POST pages/[id]/approve":
      return rule("page.approved", "page", LIVE);
    case "POST pages/[id]/retire":
      return rule("page.retired", "page", LIVE);
    case "POST products":
      return rule("product.created", "product", LIVE);
    case "PATCH products/[id]":
      return rule("product.changed", "product", LIVE);
    case "POST products/[id]/status":
      return rule("product.status_changed", "product", LIVE);
    case "POST products/[id]/versions":
      return rule("product.version_created", "product", LIVE);
    case "POST categories":
      return rule("category.created", "category", LIVE);
    case "PATCH categories/[id]":
      return rule("category.changed", "category", LIVE);
    case "PUT flags":
      return rule("flag.changed", "flag", LIVE);
    case "PUT languages":
      return rule("language.changed", "language", LIVE);
    case "PUT providers":
      return rule("provider.changed", "provider", LIVE);
    case "PATCH members/[id]":
      return rule("member.role_changed", "member", MEMBER);
    case "DELETE members/[id]":
      return rule("member.removed", "member", MEMBER);
    case "POST members/[id]/sign-out":
      return rule("member.signed_out", "member", MEMBER);
    case "POST members/[id]/reconcile":
      return rule("member.reconciled", "member", MEMBER);
    case "POST recovery-codes":
      return rule("mfa.recovery_codes_replaced", "user", SECOND_FACTOR);
    case "POST authenticator/remove":
      return rule("mfa.authenticator_removed", "user", SECOND_FACTOR);
    case "POST enrolment/start":
    case "POST enrolment/confirm":
      return rule("mfa.enrolled", "user", SECOND_FACTOR);
    case "POST session/verify": {
      const recovery = isPlainObject(body) && body.factor === "recovery";
      return rule(recovery ? "signin.recovery" : "signin.mfa", "user", SECOND_FACTOR);
    }
    default:
      return null;
  }
}

interface Named {
  readonly resourceType: string;
  readonly resourceId: string;
  readonly settingKey?: string;
}

/**
 * What the refusal was about. Anything that does not exist is named by its kind only, so invented
 * IDs can neither reach the log nor add rows to it.
 */
async function targetOf(
  request: AdminRequest,
  target: Target,
  userId: string,
  id: string,
  body: unknown,
): Promise<Named> {
  const { runtime } = request;
  const named = (resourceId: string, settingKey?: string): Named => ({
    resourceType: target,
    resourceId,
    ...(settingKey ? { settingKey } : {}),
  });
  const sent = isPlainObject(body) ? body : {};
  const word = (value: unknown) => (typeof value === "string" ? value : "");

  if (target === "user") return named(userId);
  if (target === "release" || target === "content-release") return named(target);
  if (target === "content") {
    const item = id
      ? await contentOf(runtime)
          .then((content) => content.getItem(id))
          .catch(() => null)
      : null;
    return named(item?.id ?? target);
  }
  if (target === "order") {
    const store = scopedStore(runtime.store, "report_review");
    const order = ROW_ID.test(id) ? await store.get("orders", id) : null;
    return named(order?.$id ?? target);
  }
  if (target === "page") {
    // An invented address is not a name we know, even when its form is allowed.
    const saved =
      pageTypeOf(id) !== null &&
      (await configStore(runtime).list("page_content", {
        filters: [{ field: "defKey", op: "eq", value: id }],
        limit: 1,
      }));
    return named(saved && saved.length > 0 ? id : target);
  }
  if (target === "product" || target === "category") {
    const table = target === "product" ? "products" : "product_categories";
    const row = ROW_ID.test(id) ? await configStore(runtime).get(table, id) : null;
    return named(row?.$id ?? target);
  }
  if (target === "setting") {
    if (id) {
      const revision = ROW_ID.test(id) ? await readRevision(configStore(runtime), id) : null;
      return revision ? named(revision.id, revision.key) : named(target);
    }
    const key = word(sent.key);
    return getConfigKey(key) ? named(key, key) : named(target);
  }
  if (target === "member") {
    const member = (await runtime.identity.listMemberships()).find((m) => m.id === id);
    if (member) return named(member.userId);
    // Someone removed outside this app is named by user ID.
    const records = await membersOf(runtime).list();
    return named(records.has(id) ? id : target);
  }
  const controls = await listControls(configStore(runtime));
  const wanted =
    target === "flag"
      ? flagRowId({
          flagKey: word(sent.flagKey),
          scope: word(sent.scope),
          scopeId: word(sent.scopeId),
        })
      : target === "language"
        ? languageRowId(word(sent.code))
        : providerRowId(word(sent.providerKey));
  const rows = controls[`${target}s`];
  return named(rows.some((row) => row.id === wanted) ? wanted : target);
}

/**
 * Records one refusal, if the table above lists it. It never throws and never changes the
 * refusal: a row that cannot be saved is logged by code.
 */
export async function recordRefusal(input: {
  readonly route: AdminRouteName;
  readonly request: AdminRequest;
  readonly userId: string;
  readonly id: string;
  readonly body: unknown;
  readonly error: unknown;
}): Promise<void> {
  const { request, userId, error } = input;
  const { runtime, requestId } = request;
  if (isAudited(error)) return;
  const refusal = toAdminError(error);
  const found = ruleFor(input.route, input.body);
  // A reserved row or scope is recorded whatever answer hides it.
  if (!found || !(refusal.reserved || found.codes.includes(refusal.code))) return;
  try {
    const target = await targetOf(request, found.target, userId, input.id, input.body);
    const reason = refusal.reserved ? "reserved" : (refusal.reason ?? refusal.code);
    // One row per person, action, reason, thing and hour: repeating must not use up writes.
    const hour = Math.floor(runtime.clock.nowMs() / 3_600_000);
    await auditOf(runtime).appendBestEffort(
      {
        actorType: "admin",
        actorId: userId,
        actionCode: `${found.action}.refused`,
        resourceType: target.resourceType,
        resourceId: target.resourceId,
        outcome: refusal.reserved || DENIALS.includes(refusal.code) ? "denied" : "failed",
        detail: { reason, ...(target.settingKey ? { settingKey: target.settingKey } : {}) },
        requestId,
      },
      runtime.logger,
      rowIdFrom(
        "aud_",
        canonicalJson(["refused", userId, found.action, reason, target.resourceId, hour]),
      ),
    );
  } catch {
    // Naming the target failed. The refusal stands.
    runtime.logger.write({
      time: runtime.clock.nowIso(),
      level: "error",
      event: "audit",
      code: "audit_write_failed",
      requestId,
    });
  }
}
