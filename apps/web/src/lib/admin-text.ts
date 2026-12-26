/**
 * Words for server codes and stored values. See docs/phase-04/design.md sections 1, 7 and 6.10.
 * No screen shows a server message or a code name to a person.
 */
import type { AdminErrorCode } from "@arthaveda/admin/contract";

export interface CodeText {
  readonly title: string;
  readonly body: string;
  /** `retry` repeats the same request with the same key. */
  readonly action?: "retry" | "check" | "reload";
}

const text = (title: string, body = "", action?: CodeText["action"]): CodeText => ({
  title,
  body,
  ...(action ? { action } : {}),
});

const UNKNOWN_RESULT = text(
  "We don't know if this worked",
  "The answer didn't arrive. Press Check result. It won't be done twice.",
  "check",
);

export const CODE_TEXT: Record<AdminErrorCode | "offline", CodeText> = {
  invalid_request: text("Something in this form can't be sent", "Check the marked fields."),
  signin_failed: text(
    "Email or password is not correct, or this account can't use the admin area.",
  ),
  code_invalid: text("That code is not correct. Nothing has been changed. Enter a new code."),
  session_required: text("Not saved", "Sign in to save."),
  mfa_required: text("Enter your code", "Finish signing in, then try again.", "reload"),
  enrolment_closed: text("Setup is not open", "Ask the owner of this website to open it again."),
  forbidden: text(
    "You can't do this with your role",
    "Nothing has been changed. Your role may have changed since you opened this page.",
    "reload",
  ),
  fresh_auth_required: text("Enter a new code", "This action needs a new 6-digit code."),
  bad_origin: text(
    "This request was blocked for safety",
    "Nothing has been changed. Open the admin area from its normal address and try again.",
  ),
  locked_setting: text("This setting is fixed and can't be changed."),
  fixed_off: text(
    "AI writing can't be turned on here. It needs a change in the code that the owner approves.",
  ),
  self_approval: text(
    "Someone else has to publish this",
    "You saved one of these changes, so you can't approve it.",
  ),
  last_owner: text(
    "There must always be an owner",
    "Nothing has been changed. The person who runs the technical setup can replace the owner.",
  ),
  owner_only: text(
    "Only the owner can publish this",
    "It changes policies, notices, contact details or prices, or a page the owner hasn't approved. Nothing has been changed.",
  ),
  no_pages: text(
    "This release has no website pages",
    "Going back to it would empty the website and stop new orders and accounts. Nothing has been changed.",
  ),
  site_problems: text(
    "Something on the website has to be fixed first",
    "Nothing has been published. The list shows what and where.",
    "reload",
  ),
  product_incomplete: text(
    "This product is not complete",
    "Its form, calculation, report or PDF is missing, or the report doesn't exist in this language. Nothing has been saved.",
  ),
  not_found: text("This no longer exists", "It may have been changed by someone else.", "reload"),
  stale: text("Someone else changed this", "Nothing was changed by you."),
  idempotency_mismatch: text(
    "This form is out of date",
    "Nothing new has been saved. Check your entries and save again.",
  ),
  invalid_transition: text(
    "This can't be done any more",
    "Its status has changed since you opened this page.",
    "reload",
  ),
  change_in_progress: text(
    "Another member change is running right now",
    "Nothing has been changed. Try again in 2 minutes.",
    "retry",
  ),
  duplicate_code: text("That code has already been used. Wait for the next one, up to 30 seconds."),
  config_invalid: text("These settings don't fit together", "Nothing has been saved."),
  limit: text("This is too long or too many", "Nothing has been changed. Make it smaller."),
  throttled: text("Too many attempts"),
  service_refused: text(
    "The sign-in service refused this",
    "It was not refused because of your role. Reload the page to see the current state.",
    "reload",
  ),
  admin_unavailable: text(
    "Admin is not available",
    "The admin area is not set up on this server. The public website is not affected.",
  ),
  unavailable: text(
    "The server is not available",
    "This has not been saved. What you entered is still here.",
    "retry",
  ),
  unknown_outcome: UNKNOWN_RESULT,
  report_blocked: text(
    "Nobody can approve this report",
    "Nothing has been changed. The page shows the reason.",
    "reload",
  ),
  nothing_published: text(
    "There are no published texts to make it from",
    "Nothing has been changed. Publish the report texts first.",
  ),
  reports_closed: text(
    "Saved reports can't be opened here",
    "This website has no key for them. Everything else works.",
  ),
  offline: text("You are offline", "Connect to the internet first."),
};

/** Our own check has ended the access. The sign-in service's own record is only an extra. */
export const SERVICE_SESSIONS_OPEN = text(
  "Admin access has ended, but the sign-in service did not confirm it",
  "Nobody can use the old sign-ins to open the admin area. The sign-in service may keep its own record of them for up to 8 hours.",
);

export function codeText(code: string): CodeText {
  return (
    (CODE_TEXT as Record<string, CodeText>)[code] ??
    text("Something went wrong", "Reload the page to see the current state.", "reload")
  );
}

/** Rounded up to whole minutes. */
export function waitText(seconds: number | undefined): string {
  const minutes = Math.max(1, Math.ceil((seconds ?? 0) / 60));
  return minutes === 1 ? "1 minute" : `${minutes} minutes`;
}

export const ROLE_NAMES: Record<string, string> = {
  owner: "Owner",
  administrator: "Administrator",
  content: "Content",
  support: "Support",
  reviewer: "Reviewer",
  analyst: "Analyst",
};

export const roleNames = (roles: readonly string[]) =>
  roles.map((r) => ROLE_NAMES[r] ?? r).join(", ") || "no access";

export const ROLE_HELP: Record<string, string> = {
  administrator: "settings, products, publishing and switches",
  content: "writes the pages of the website",
  support: "no tools yet",
  reviewer: "reads and decides saved reports",
  analyst: "no tools yet",
};

export const SETTING_GROUPS: readonly { title: string; keys: readonly string[] }[] = [
  {
    title: "Website",
    keys: [
      "site.banner",
      "site.contact",
      "look.colour",
      "look.start",
      "site.notice",
      "language.policy",
    ],
  },
  {
    title: "Orders",
    keys: ["commerce.currencies", "commerce.maxPriceMinor", "limits.familyProfiles"],
  },
  { title: "Reports", keys: ["report.chapters", "report.rules", "report.renderer"] },
  { title: "Delivery", keys: ["delivery.policy", "retry.jobs"] },
  { title: "Protected", keys: ["spend.policy", "privacy.policy"] },
];

export const SETTING_NAMES: Record<string, string> = {
  "site.banner": "Note at the top of every page",
  "site.contact": "Contact details",
  "look.colour": "Main colour",
  "look.start": "Top of the start page",
  "site.notice": "Website notice (not used)",
  "language.policy": "Languages offered",
  "commerce.currencies": "Currencies",
  "commerce.maxPriceMinor": "Highest price",
  "limits.familyProfiles": "Family profiles per customer",
  "report.chapters": "Report chapters (not used)",
  "report.rules": "Report rules (not used)",
  "report.renderer": "Report maker",
  "delivery.policy": "Delivery",
  "retry.jobs": "Repeat attempts",
  "spend.policy": "Spending",
  "privacy.policy": "Privacy",
};

export const settingName = (key: string) => SETTING_NAMES[key] ?? "Other setting";

export const FLAGS: Record<string, { name: string; description: string }> = {
  "ordering.enabled": { name: "Taking orders", description: "Customers can place new orders." },
  "delivery.whatsapp": {
    name: "WhatsApp delivery",
    description: "Reports can be sent on WhatsApp. Simulated for now.",
  },
  "delivery.email": {
    name: "Email delivery",
    description: "Reports can be sent by email. Simulated for now.",
  },
  "ai.writing": {
    name: "AI writing",
    description:
      "Not used. Reports are made from approved texts only, and no customer details go to an AI provider.",
  },
};

export const flagName = (key: string) => FLAGS[key]?.name ?? key;

export const PROVIDERS: Record<string, { name: string; kind: string }> = {
  astrologyapi: { name: "AstrologyAPI", kind: "Astrology calculations" },
  gemini: { name: "Gemini", kind: "AI writing" },
  groq: { name: "Groq", kind: "AI writing" },
  "meta-whatsapp": { name: "WhatsApp (Meta)", kind: "Messages" },
  resend: { name: "Resend", kind: "Email" },
  "meta-capi": { name: "Meta conversions", kind: "Analytics" },
};

export const providerName = (key: string) => PROVIDERS[key]?.name ?? key;

export const LANGUAGE_STATES: Record<string, string> = {
  enabled: "On",
  in_review: "In review",
  disabled: "Disabled",
};

/** `24 Dec 2026, 14:05`, in the viewer's time zone. */
export function formatTime(iso: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(iso));
}

export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

type Value = Record<string, unknown>;

export const COLOUR_NAMES: Record<string, string> = {
  plum: "Plum",
  indigo: "Indigo",
  teal: "Teal",
  slate: "Slate",
};
export const START_NAMES: Record<string, string> = {
  plum: "In the main colour",
  white: "White",
};
export const CONTACT_NAMES: Record<string, string> = {
  legalName: "Name of the business",
  address: "Postal address",
  email: "Email",
  phone: "Phone",
  hours: "When someone answers",
  officerName: "Person for complaints",
  officerTitle: "Their position",
  officerEmail: "Their email",
  officerPhone: "Their phone",
};

const CONDITIONS: Record<string, string> = {
  equals: "equals",
  notEquals: "does not equal",
  in: "is one of",
  exists: "exists",
  greaterThan: "is more than",
  lessThan: "is less than",
};
export const CONDITION_NAMES = CONDITIONS;

const yesNo = (v: unknown) => (v ? "yes" : "no");
export const rupees = (paise: unknown) =>
  `₹${(Number(paise) / 100).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;

/** Zero means that nobody has decided on a price. */
export const priceText = ({ priceMinor, currency }: { priceMinor: number; currency: string }) =>
  priceMinor === 0
    ? "no price yet"
    : currency === "INR"
      ? rupees(priceMinor)
      : `${currency} ${priceMinor / 100}`;

/** A stored setting value in words. */
const languageName = (code: unknown): string =>
  new Intl.DisplayNames(["en"], { type: "language" }).of(String(code)) ?? String(code);

export function summarize(key: string, value: unknown): string {
  if (value === null || value === undefined) return "Not set";
  const v = value as Value;
  switch (key) {
    case "site.notice":
      return String(value) || "No notice";
    case "site.banner":
      return v.en ? `English: ${String(v.en)}\nHindi: ${String(v.hi)}` : "No note";
    case "site.contact":
      return Object.entries(CONTACT_NAMES)
        .map(([field, name]) => `${name}: ${String(v[field] || "missing")}`)
        .join("\n");
    case "look.colour":
      return COLOUR_NAMES[String(value)] ?? "Not known";
    case "look.start":
      return START_NAMES[String(value)] ?? "Not known";
    case "language.policy":
      return `Main: ${languageName(v.default)}. Offered: ${(v.offered as string[]).map(languageName).join(", ")}`;
    case "commerce.currencies": {
      const all = v.supported as string[];
      return all.length === 1
        ? `${all[0]} only`
        : `${all.join(" and ")}, ${String(v.default)} main`;
    }
    case "commerce.maxPriceMinor":
      return rupees(value);
    case "limits.familyProfiles":
      return String(value);
    case "report.chapters": {
      const list = value as string[];
      return `${plural(list.length, "chapter")}: ${list.map((c) => c.replaceAll("_", " ")).join(", ")}`;
    }
    case "report.rules": {
      const rules = value as { field: string; operator: string; value: unknown }[];
      if (!rules.length) return "No rules";
      return rules
        .map((r) => {
          const operand = Array.isArray(r.value)
            ? r.value.join(", ")
            : typeof r.value === "boolean"
              ? yesNo(r.value)
              : String(r.value);
          return `${r.field} ${CONDITIONS[r.operator] ?? r.operator} ${operand}`;
        })
        .join("; ");
    }
    case "report.renderer":
      return "Simulated report maker";
    case "delivery.policy":
      return `${v.primary === "whatsapp" ? "WhatsApp" : "Website"} first, ${plural(Number(v.maxAttempts), "attempt")}, email extra: ${yesNo(v.emailOptional)}, storage time ${plural(Number(v.retentionDays), "day")} (not used)`;
    case "retry.jobs":
      return `${plural(Number(v.maxAttempts), "attempt")}, wait ${String(v.baseBackoffSeconds)} to ${String(v.maxBackoffSeconds)} seconds`;
    case "spend.policy":
      return "All paid services off, limit ₹0";
    case "privacy.policy":
      return "No birth or contact details in AI requests or logs";
    default:
      return "Stored value";
  }
}

export interface ActivityRecord {
  readonly id: string;
  readonly actorType: string;
  readonly actorId: string;
  readonly actorName: string | null;
  readonly action: string;
  readonly outcome: string;
  readonly occurredAt: string;
  readonly targetName: string | null;
  readonly detail: Record<string, unknown>;
}

const changed = (what: string, name: string | null) => (name ? `${what}: ${name}` : what);

/** What someone tried to do, for a change that was refused or did not go through. */
const ATTEMPTS: Record<string, string> = {
  "config.draft_created": "start a draft",
  "config.draft_updated": "save a draft",
  "config.submitted": "send for review",
  "config.published": "publish a release",
  "config.rolled_back": "go back to an earlier release",
  "config.retired": "retire a version",
  "flag.changed": "change a feature control",
  "language.changed": "change a language",
  "provider.changed": "change a provider",
  "content.approved": "approve report texts",
  "content.sent_back": "send a report text back",
  "content.published": "publish report texts",
  "content.rolled_back": "go back to earlier report texts",
  "content.withdrawn": "withdraw a report text",
  "page.draft_created": "start a draft of a page",
  "page.draft_updated": "save a draft of a page",
  "page.submitted": "hand in a page",
  "page.approved": "approve a page",
  "page.retired": "retire a version of a page",
  "product.created": "create a product",
  "product.changed": "change a product",
  "product.status_changed": "pause, sell or end a product",
  "product.version_created": "create a product version",
  "category.created": "create a category",
  "category.changed": "change a category",
  "report.opened": "open a report",
  "report.approved": "approve a report",
  "report.rejected": "keep a report back",
  "report.remade": "make a new version of a report",
  "report.pdf_opened": "open the PDF of a report",
  "report.pdf_remade": "make the PDF of a report again",
  "member.role_changed": "change a role",
  "member.removed": "remove a member",
  "member.signed_out": "sign a member out",
  "member.reconciled": "accept an outside change",
  "mfa.enrolled": "set up an authenticator app",
  "mfa.recovery_codes_replaced": "replace recovery codes",
  "mfa.authenticator_removed": "remove the authenticator app",
};

const REASONS: Record<string, string> = {
  on: "On",
  off: "Off",
  replacement: "Replacing the authenticator app",
  forbidden: "Not allowed for this account",
  owner_role: "The owner role can't be given here",
  own_membership: "Nobody can change their own membership",
  not_an_owner: "Only an owner can change members",
  last_owner: "There must always be an owner",
  self_approval: "Someone else has to approve their work",
  locked_setting: "It is fixed and can't be changed",
  fixed_off: "It can only be turned on by a change in the code",
  reserved: "It is reserved for the system",
  fresh_auth_required: "A new 6-digit code was needed",
  enrolment_closed: "Authenticator setup was not open",
  not_found: "It does not exist",
  stale: "It had changed since it was looked at",
  invalid_transition: "Its status doesn't allow this",
  idempotency_mismatch: "The form was out of date",
  config_invalid: "The settings don't fit together",
  change_in_progress: "Another member change was running",
  refused: "The sign-in service refused",
  service_refused: "The sign-in service refused",
  unknown_outcome: "The sign-in service did not answer",
  owner_replaced: "The owner was replaced after losing access",
  limit: "Too long or too many",
  owner_only: "Only the owner can publish this",
  no_pages: "That release has no website pages",
  site_problems: "Something on the website had to be fixed first",
  product_incomplete: "The product was not complete",
  wrong: "It was wrong",
  unclear: "It was unclear",
  unsafe: "It could harm someone",
  no_longer_wanted: "No longer wanted",
};

export function activityText(record: ActivityRecord): string {
  const d = record.detail;
  const base = record.action.replace(/\.refused$/, "");
  const attempt = ATTEMPTS[base];
  // A member change that failed part way keeps the change's own code.
  if (record.outcome !== "success" && (base !== record.action || attempt)) {
    const lead = record.outcome === "denied" ? "Refused" : "Did not go through";
    const about = d.settingKey ? ` (${settingName(String(d.settingKey))})` : "";
    const reason = REASONS[String(d.reason)];
    return `${lead}: tried to ${attempt ?? "sign in with a code"}${about}${reason ? `. ${reason}` : ""}`;
  }
  const started = record.action.endsWith(".requested") ? "Started: " : "";
  const action = record.action.replace(/\.requested$/, "");
  const setting = d.settingKey ? settingName(String(d.settingKey)) : null;
  const failed = record.outcome !== "success";
  const page = d.pageKey ? pageName(String(d.pageKey)) : null;
  const slug = d.slug ? String(d.slug) : null;
  const roles = (v: unknown) => roleNames((v as string[] | undefined) ?? []);
  const say = (): string => {
    switch (action) {
      case "signin.password":
        return failed ? "Sign-in failed" : "Password accepted";
      case "signin.mfa":
        return failed ? "Wrong code" : "Signed in with a code";
      case "signin.recovery":
        return failed ? "Wrong recovery code" : "Signed in with a recovery code";
      case "signin.throttled":
        return "Sign-in blocked after too many attempts";
      case "session.confirmed":
        return failed ? "Wrong code" : "Entered a new code";
      case "session.signed_out":
        return "Signed out";
      case "session.others_signed_out":
        return "Signed out other devices";
      case "session.service_ended":
        return failed
          ? "Admin access ended, but the sign-in service did not confirm ending its own sign-ins"
          : "The sign-in service ended its own sign-ins too";
      case "mfa.enrolment_opened":
        return "Authenticator setup opened";
      case "mfa.enrolled":
        return "Authenticator app set up";
      case "mfa.recovery_codes_created":
        return "Recovery codes created";
      case "mfa.recovery_codes_replaced":
        return "Recovery codes replaced";
      case "mfa.authenticator_removed":
        return "Authenticator app removed";
      case "access.denied":
        return "Tried to use something their role doesn't allow";
      case "member.provisioned":
        return "Member added";
      case "member.role_changed":
        return `Role changed from ${roles(d.fromRoles)} to ${roles(d.toRoles)}`;
      case "member.removed":
        return "Member removed";
      case "member.signed_out":
        return "Member signed out everywhere";
      case "member.reconciled":
        return "Outside change accepted";
      case "config.draft_created":
        return changed("Draft started", setting);
      case "config.draft_updated":
        return changed("Draft saved", setting);
      case "config.submitted":
        return changed("Sent for review", setting);
      case "config.published":
        return `Release ${String(d.releaseNumber ?? "")} published`;
      case "config.rolled_back":
        return `Went back to release ${String(d.releaseNumber ?? "")}`;
      case "config.retired":
        return changed("Version retired", setting);
      case "flag.changed":
        return changed("Feature control changed", record.targetName && flagName(record.targetName));
      case "language.changed":
        return changed("Language changed", record.targetName);
      case "provider.changed":
        return changed("Provider changed", record.targetName && providerName(record.targetName));
      case "content.approved":
        return `${plural(Number(d.items ?? 0), "rule or text", "rules and texts")} approved`;
      case "content.sent_back":
        return "Report text sent back with a note";
      case "content.published":
        return `Report texts published, release ${String(d.releaseNumber ?? "")}`;
      case "content.rolled_back":
        return `Went back to report texts of release ${String(d.releaseNumber ?? "")}`;
      case "content.withdrawn":
        return "Report text withdrawn";
      case "page.draft_created":
        return changed("Draft of a page started", page);
      case "page.draft_updated":
        return changed("Draft of a page saved", page);
      case "page.submitted":
        return changed("Page handed in", page);
      case "page.approved":
        return changed("Page approved", page);
      case "page.retired":
        return changed("Version of a page retired", page);
      case "product.created":
        return changed("Product created", slug);
      case "product.changed":
        return changed("Product changed", slug);
      case "product.status_changed":
        return changed(STATUS_CHANGES[String(d.status)] ?? "Product changed", slug);
      case "product.version_created":
        return changed("Product version created", slug);
      case "category.created":
        return changed("Category created", slug);
      case "category.changed":
        return changed("Category changed", slug);
      case "report.opened":
        return `Report opened, version ${String(d.revision ?? "")}`;
      case "report.approved":
        return `Report approved, version ${String(d.revision ?? "")}`;
      case "report.rejected":
        return `Report kept back, version ${String(d.revision ?? "")}`;
      case "report.remade":
        return `New report version made, version ${String(d.revision ?? "")}`;
      case "report.pdf_opened":
        return `PDF opened, version ${String(d.revision ?? "")}`;
      case "report.pdf_remade":
        return `PDF made again, version ${String(d.revision ?? "")}`;
      case "order.cancelled_by_guest":
        return "Order cancelled by the guest";
      case "customer.erased":
        return "Contact and birth details deleted";
      case "retention.run":
        return `Clean-up: ${plural(Number(d.closed ?? 0), "order")} closed, details of ${plural(Number(d.erased ?? 0), "customer")} deleted`;
      default:
        if (action in ACCOUNT_ACTIVITY) return ACCOUNT_ACTIVITY[action]!;
        return "Other activity";
    }
  };
  return started + say();
}

const STATUS_CHANGES: Record<string, string> = {
  active: "Product for sale again",
  paused: "Product paused",
  retired: "Product ended",
};

const PAGE_NAMES: Record<string, string> = {
  home: "Start page",
  reports: "All reports",
  questions: "Questions",
  contact: "Contact",
  delivery: "How you get your report",
  "how-reports-are-made": "How we make reports",
  privacy: "Privacy",
  consent: "Your consent",
  refunds: "Cancelling and refunds",
  terms: "Terms",
  "order-notice": "Order notice",
  "account-notice": "Account notice",
};
/** The page about a report is named after its address. */
export const pageName = (key: string) =>
  PAGE_NAMES[key] ?? (key.startsWith("report-") ? `Report page: ${key.slice(7)}` : key);

const ACCOUNT_ACTIVITY: Record<string, string> = {
  "account.created": "Customer account created",
  "account.signed_in": "Customer signed in",
  "account.signed_out_everywhere": "Customer signed out everywhere",
  "account.recovered": "Customer account opened with its recovery code",
  "account.recovery_code_replaced": "Customer made a new recovery code",
  "account.number_change_requested": "Number change asked for, waiting 48 hours",
  "account.number_change_stopped": "Waiting number change stopped",
  "account.number_changed": "Customer changed the mobile number",
  "account.browser_remembered": "Customer browser remembered",
  "account.browsers_forgotten": "Customer browsers forgotten",
  "account.order_linked": "Guest order added to a customer account",
  "account.order_removed": "Order removed from a customer account",
  "account.deleted": "Customer account deleted",
  "account.retention_run": "Clean-up of customer accounts",
};

export function activityPerson(record: ActivityRecord): string {
  if (record.actorName) return record.actorName;
  if (record.actorType === "service") return "Technical setup";
  if (record.actorType === "customer") {
    return record.action.startsWith("account.") ? "A customer" : "A guest";
  }
  if (record.actorType === "system") return "Not known";
  return "Another member";
}

const DETAIL_NAMES: Record<string, string> = {
  settingKey: "Setting",
  contentKey: "Rule or text",
  language: "Language",
  scope: "Where",
  pageKey: "Page",
  slug: "Address",
  version: "Version",
  revision: "Report version",
  releaseNumber: "Release",
  fields: "Changed fields",
  fromRoles: "From role",
  toRoles: "To role",
  reason: "Reason",
  selfApproved: "Approved own work",
};

export const SCOPE_NAMES: Record<string, string> = {
  global: "Everywhere",
  product: "One product",
  product_version: "One product version",
};

/** Only the listed keys are shown. */
export function activityDetails(record: ActivityRecord): [string, string][] {
  return Object.entries(DETAIL_NAMES)
    .filter(([key]) => record.detail[key] !== undefined)
    .map(([key, label]) => {
      const v = record.detail[key];
      if (key === "settingKey") return [label, settingName(String(v))];
      if (key === "pageKey") return [label, pageName(String(v))];
      if (key === "scope") return [label, SCOPE_NAMES[String(v)] ?? String(v)];
      if (key === "reason") return [label, REASONS[String(v)] ?? "Other"];
      if (key === "fromRoles" || key === "toRoles") return [label, roleNames(v as string[])];
      if (typeof v === "boolean") return [label, v ? "Yes" : "No"];
      return [label, Array.isArray(v) ? v.join(", ") : String(v)];
    });
}
