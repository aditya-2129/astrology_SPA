/**
 * The allowlist. A setting, flag, adapter, renderer, operator or secret name that is
 * not registered here cannot be configured. New capabilities need code.
 */
import {
  boolean,
  fixed,
  integer,
  invalid,
  list,
  matching,
  object,
  oneOf,
  safeText,
  type Parser,
} from "./validate.ts";
import { NO_CONTACT, siteContact } from "../site/contact.ts";

export const CONFIG_SCOPES = ["global", "product", "product_version"] as const;
export type ConfigScope = (typeof CONFIG_SCOPES)[number];

export const ALLOWED_CURRENCIES = ["INR", "USD"] as const;
export const REGISTERED_RENDERERS = ["mock-renderer"] as const;
export const REGISTERED_OPERATORS = [
  "equals",
  "notEquals",
  "in",
  "exists",
  "greaterThan",
  "lessThan",
] as const;
export const PROVIDER_KINDS = ["astrology", "ai", "messaging", "email", "analytics"] as const;
export type ProviderKind = (typeof PROVIDER_KINDS)[number];
export const REGISTERED_ADAPTERS: Record<ProviderKind, readonly string[]> = {
  astrology: ["mock-astrology"],
  ai: ["mock-gemini", "mock-groq"],
  messaging: ["mock-whatsapp"],
  email: ["mock-resend"],
  analytics: ["mock-analytics"],
};
/** Environment variable names only. The database never holds a secret value. */
export const KNOWN_SECRET_NAMES = [
  "ASTROLOGY_API_KEY",
  "GEMINI_API_KEY",
  "GROQ_API_KEY",
  "META_WHATSAPP_ACCESS_TOKEN",
  "RESEND_API_KEY",
  "META_CAPI_ACCESS_TOKEN",
] as const;
export const FLAG_KEYS = [
  "ordering.enabled",
  "delivery.whatsapp",
  "delivery.email",
  "ai.writing",
] as const;
export const FLAG_SCOPES = ["global", "product", "language"] as const;

export const languageCode = matching(/^[a-z]{2,3}(-[A-Z]{2})?$/, "a language code");
export const slug = matching(/^[a-z][a-z0-9_-]{0,63}$/, "a lower-case slug");
const fieldPath = matching(
  /^(?!.*(__proto__|constructor|prototype))[a-z][a-zA-Z0-9]*(\.[a-z][a-zA-Z0-9]*){0,4}$/,
  "a field path",
);

const ruleNumber = integer(-1_000_000_000, 1_000_000_000);
const ruleScalar: Parser<string | number | boolean> = (value, path) => {
  if (typeof value === "boolean") return value;
  if (typeof value === "number") return ruleNumber(value, path);
  return safeText(100)(value, path);
};

/** The operand type each operator accepts. */
const RULE_OPERANDS: Record<(typeof REGISTERED_OPERATORS)[number], Parser<unknown>> = {
  equals: ruleScalar,
  notEquals: ruleScalar,
  in: list(safeText(100), { min: 1, max: 50 }),
  exists: boolean,
  greaterThan: ruleNumber,
  lessThan: ruleNumber,
};

const ruleShape = object({
  field: fieldPath,
  operator: oneOf(REGISTERED_OPERATORS),
  value: (value: unknown) => value,
});
const rule: Parser<{ field: string; operator: string; value: unknown }> = (value, path) => {
  const out = ruleShape(value, path);
  return { ...out, value: RULE_OPERANDS[out.operator](out.value, `${path}.value`) };
};

const currencies: Parser<{ default: string; supported: string[] }> = (value, path) => {
  const out = object({
    default: oneOf(ALLOWED_CURRENCIES),
    supported: list(oneOf(ALLOWED_CURRENCIES), { min: 1, max: 8, unique: true }),
  })(value, path);
  if (!out.supported.includes(out.default)) invalid(path, "default currency is not supported");
  return out;
};

const languagePolicy: Parser<{ default: string; offered: string[] }> = (value, path) => {
  const out = object({
    default: languageCode,
    offered: list(languageCode, { min: 1, max: 20, unique: true }),
  })(value, path);
  if (!out.offered.includes(out.default)) invalid(path, "default language is not offered");
  return out;
};

const retryJobs: Parser<{
  maxAttempts: number;
  baseBackoffSeconds: number;
  maxBackoffSeconds: number;
}> = (value, path) => {
  const out = object({
    maxAttempts: integer(1, 10),
    baseBackoffSeconds: integer(10, 3_600),
    maxBackoffSeconds: integer(10, 3_600),
  })(value, path);
  if (out.maxBackoffSeconds < out.baseBackoffSeconds) invalid(path, "maximum backoff below base");
  return out;
};

const deliveryPolicy = object({
  primary: oneOf(["whatsapp", "website"] as const),
  websiteDownload: fixed(true),
  emailOptional: boolean,
  emailRequired: fixed(false),
  paidFallback: fixed(false),
  retentionDays: integer(1, 365),
  maxAttempts: integer(1, 10),
});

const spendPolicy = object({
  paidAiEnabled: fixed(false),
  paidMessagingEnabled: fixed(false),
  paidOtpEnabled: fixed(false),
  autoUpgradeEnabled: fixed(false),
  ceilingMicros: fixed(0),
});

const privacyPolicy = object({
  birthDataInAiPrompts: fixed(false),
  contactInAiPrompts: fixed(false),
  personalDataInLogs: fixed(false),
  emailRequired: fixed(false),
});

export interface ConfigKeyDefinition {
  readonly key: string;
  readonly valueType: "string" | "integer" | "boolean" | "json";
  readonly scopes: readonly ConfigScope[];
  readonly publicAllowed: boolean;
  readonly defaultValue: unknown;
  readonly parse: Parser<unknown>;
  /** The release format that first knew this key. Older releases do not hold it. */
  readonly since: 1 | 2;
}

export const SITE_COLOURS = ["plum", "indigo", "teal", "slate"] as const;
export type SiteColour = (typeof SITE_COLOURS)[number];
export const START_LOOKS = ["plum", "white"] as const;
export type StartLook = (typeof START_LOOKS)[number];
/** A note at the top of every public page. Empty: none. Never in one language only. */
const banner: Parser<{ en: string; hi: string }> = (value, path) => {
  const out = object({ en: safeText(300), hi: safeText(300) })(value, path);
  if ((out.en === "") !== (out.hi === "")) invalid(path, "the note needs both languages");
  return out;
};

const ALL = CONFIG_SCOPES;
const GLOBAL = ["global"] as const;

function define(
  key: string,
  valueType: ConfigKeyDefinition["valueType"],
  scopes: readonly ConfigScope[],
  publicAllowed: boolean,
  defaultValue: unknown,
  parse: Parser<unknown>,
  since: 1 | 2 = 1,
): ConfigKeyDefinition {
  return { key, valueType, scopes, publicAllowed, defaultValue, parse, since };
}

/** Code defaults are deliberately conservative. Business values come from seeds and releases. */
export const CONFIG_KEYS: readonly ConfigKeyDefinition[] = [
  define("site.notice", "string", ALL, true, "", safeText(500)),
  define(
    "commerce.currencies",
    "json",
    GLOBAL,
    true,
    { default: "INR", supported: ["INR"] },
    currencies,
  ),
  define("commerce.maxPriceMinor", "integer", GLOBAL, false, 0, integer(0, 10_000_000)),
  define("limits.familyProfiles", "integer", GLOBAL, false, 1, integer(1, 20)),
  define(
    "retry.jobs",
    "json",
    ["global", "product"],
    false,
    { maxAttempts: 3, baseBackoffSeconds: 60, maxBackoffSeconds: 3_600 },
    retryJobs,
  ),
  define("language.policy", "json", ALL, true, { default: "en", offered: ["en"] }, languagePolicy),
  define(
    "report.chapters",
    "json",
    ALL,
    false,
    ["summary"],
    list(slug, { min: 1, max: 40, unique: true }),
  ),
  define("report.renderer", "string", ALL, false, "mock-renderer", oneOf(REGISTERED_RENDERERS)),
  define("report.rules", "json", ALL, false, [], list(rule, { max: 50 })),
  define(
    "delivery.policy",
    "json",
    ["global", "product"],
    false,
    {
      primary: "website",
      websiteDownload: true,
      emailOptional: false,
      emailRequired: false,
      paidFallback: false,
      retentionDays: 7,
      maxAttempts: 3,
    },
    deliveryPolicy,
  ),
  define(
    "spend.policy",
    "json",
    GLOBAL,
    false,
    {
      paidAiEnabled: false,
      paidMessagingEnabled: false,
      paidOtpEnabled: false,
      autoUpgradeEnabled: false,
      ceilingMicros: 0,
    },
    spendPolicy,
  ),
  define(
    "privacy.policy",
    "json",
    GLOBAL,
    false,
    {
      birthDataInAiPrompts: false,
      contactInAiPrompts: false,
      personalDataInLogs: false,
      emailRequired: false,
    },
    privacyPolicy,
  ),
  define("site.banner", "json", GLOBAL, true, { en: "", hi: "" }, banner, 2),
  define("site.contact", "json", GLOBAL, true, { ...NO_CONTACT }, siteContact, 2),
  define("look.colour", "string", GLOBAL, true, "plum", oneOf(SITE_COLOURS), 2),
  define("look.start", "string", GLOBAL, true, "plum", oneOf(START_LOOKS), 2),
];

const BY_KEY = new Map(CONFIG_KEYS.map((d) => [d.key, d]));

export function getConfigKey(key: string): ConfigKeyDefinition | undefined {
  return BY_KEY.get(key);
}

/** Validates one value for one scope against the registry. */
export function parseSetting(key: string, scope: string, value: unknown): unknown {
  const def = BY_KEY.get(key);
  if (!def) return invalid(key, "unknown setting key");
  if (!(def.scopes as readonly string[]).includes(scope)) {
    return invalid(key, `not configurable at scope "${scope}"`);
  }
  return def.parse(value, key);
}

/** Applied over every resolved result. No stored value can override these. */
export function enforceMandatory(values: Record<string, unknown>): Record<string, unknown> {
  const delivery = values["delivery.policy"] as Record<string, unknown>;
  return {
    ...values,
    "delivery.policy": {
      ...delivery,
      websiteDownload: true,
      emailRequired: false,
      paidFallback: false,
    },
    "spend.policy": structuredClone(BY_KEY.get("spend.policy")!.defaultValue),
    "privacy.policy": structuredClone(BY_KEY.get("privacy.policy")!.defaultValue),
  };
}
