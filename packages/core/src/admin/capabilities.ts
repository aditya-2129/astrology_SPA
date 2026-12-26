/**
 * The only source of what an admin role may do. A database row can never add a capability.
 * See docs/phase-04/implementation-plan.md section 4.
 */

export const ADMIN_ROLES = [
  "owner",
  "administrator",
  "content",
  "support",
  "reviewer",
  "analyst",
] as const;

export type AdminRole = (typeof ADMIN_ROLES)[number];

export const CAPABILITIES = [
  "overview.read",
  "account.self",
  "config.read",
  "content.draft",
  "config.draft",
  "config.publish",
  "controls.write",
  "content.approve",
  "content.publish",
  // Products, their versions and categories.
  "catalogue.manage",
  "audit.read",
  "members.read",
  "members.manage",
  // Saved reports: reading one, and deciding about it.
  "reviews.read",
  "reviews.decide",
] as const;

/** Named now so roles are settled. No workflow, page or route uses them yet. */
export const LATER_CAPABILITIES = [
  "orders.manage",
  "jobs.recover",
  "orders.lookup",
  "delivery.resend",
  "tokens.revoke",
  "analytics.read",
] as const;

export type Capability = (typeof CAPABILITIES)[number] | (typeof LATER_CAPABILITIES)[number];

const EVERYONE: readonly Capability[] = ["overview.read", "account.self"];
const CONTENT_EDITING: readonly Capability[] = ["config.read", "content.draft"];
const CONFIGURATION: readonly Capability[] = [
  ...CONTENT_EDITING,
  "config.draft",
  "config.publish",
  "controls.write",
  "catalogue.manage",
];
const SUPPORT_LATER: readonly Capability[] = ["orders.lookup", "delivery.resend", "tokens.revoke"];
const OPERATIONS_LATER: readonly Capability[] = [
  "orders.manage",
  "jobs.recover",
  ...SUPPORT_LATER,
];

const ROLE_CAPABILITIES: Readonly<Record<AdminRole, readonly Capability[]>> = Object.freeze({
  owner: [
    ...EVERYONE,
    ...CONFIGURATION,
    // Rules and texts of the report. Nobody else approves or publishes them.
    "content.approve",
    "content.publish",
    "audit.read",
    "members.read",
    "members.manage",
    "reviews.read",
    "reviews.decide",
    ...OPERATIONS_LATER,
  ],
  administrator: [...EVERYONE, ...CONFIGURATION, ...OPERATIONS_LATER],
  content: [...EVERYONE, ...CONTENT_EDITING],
  support: [...EVERYONE, ...SUPPORT_LATER],
  reviewer: [...EVERYONE, "reviews.read", "reviews.decide"],
  analyst: [...EVERYONE, "analytics.read"],
});

export function isAdminRole(role: string): role is AdminRole {
  return (ADMIN_ROLES as readonly string[]).includes(role);
}

/** The union over every known role. Unknown role names give nothing. */
export function capabilitiesFor(roles: readonly string[]): ReadonlySet<Capability> {
  const out = new Set<Capability>();
  for (const role of roles) {
    if (!isAdminRole(role)) continue;
    for (const capability of ROLE_CAPABILITIES[role]) out.add(capability);
  }
  return out;
}

const CONTENT_KEYS: readonly string[] = [
  "site.notice",
  "site.banner",
  "report.chapters", "report.rules"];

export function draftCapabilityFor(key: string): "content.draft" | "config.draft" {
  return CONTENT_KEYS.includes(key) ? "content.draft" : "config.draft";
}

/** Shown in the admin area, never drafted there. */
export const LOCKED_SETTING_KEYS: readonly string[] = Object.freeze([
  "spend.policy",
  "privacy.policy",
]);

/** Feature controls the admin area can turn off but never on. Turning one on is a code change. */
export const FIXED_OFF_FLAGS: readonly string[] = Object.freeze(["ai.writing"]);
