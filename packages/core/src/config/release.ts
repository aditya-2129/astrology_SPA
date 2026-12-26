/** Compiled release shape, dependency validation, precedence and public projection. */
import { digestCanonical } from "../canonical.ts";
import { CONTENT_LANGUAGES } from "../content/blocked.ts";
import { rowIdFrom } from "../ids.ts";
import type { PageLanguage } from "../page-language.ts";
import { pageTypeOf, siteSlug } from "../site/addresses.ts";
import { pageText } from "../site/text.ts";
import {
  ALLOWED_CURRENCIES,
  CONFIG_KEYS,
  CONFIG_SCOPES,
  FLAG_KEYS,
  FLAG_SCOPES,
  KNOWN_SECRET_NAMES,
  PROVIDER_KINDS,
  REGISTERED_ADAPTERS,
  enforceMandatory,
  getConfigKey,
  languageCode,
  parseSetting,
  slug,
  type ConfigScope,
  type ProviderKind,
} from "./registry.ts";
import {
  boolean,
  fixed,
  integer,
  invalid,
  isPlainObject,
  list,
  matching,
  object,
  oneOf,
  safeText,
} from "./validate.ts";

/**
 * The second format adds pages, categories, a mark, and the address and category of a product.
 * Releases in the first format stay readable: orders point to them. They are checked against the
 * settings of that time.
 */
export const RELEASE_SCHEMA_VERSION = 2;
/** What a release is good for. A mark for real customers does not exist yet. */
export const RELEASE_MARKS = ["test"] as const;
export type ReleaseMark = (typeof RELEASE_MARKS)[number];
export const PRODUCT_KINDS = ["birth_report", "name_report", "remedy_guide"] as const;
/** The kinds that the program can make. */
export const SUPPORTED_PRODUCT_KINDS: readonly string[] = ["birth_report"];
/** Two rows for each page, one for each language. */
export const MAX_RELEASE_PAGES = 400;

export interface ReleaseSource {
  readonly id: string;
  readonly scope: ConfigScope;
  readonly scopeId: string;
  readonly key: string;
  readonly version: number;
  readonly checksum: string;
  readonly isPublic: boolean;
  readonly value: unknown;
}

export interface FlagRecord {
  readonly flagKey: string;
  readonly scope: string;
  readonly scopeId: string;
  readonly isEnabled: boolean;
  readonly rev: number;
}

export interface LanguageRecord {
  readonly code: string;
  readonly englishName: string;
  readonly nativeName: string;
  readonly script: string;
  readonly direction: string;
  readonly fontKey: string;
  readonly fallbackCode?: string;
  readonly status: string;
  readonly sortOrder: number;
  readonly rev: number;
}

export interface ProviderRecord {
  readonly providerKey: string;
  readonly kind: string;
  readonly adapterKey: string;
  readonly mode: string;
  readonly secretRef?: string;
  readonly config: unknown;
  readonly spendCeilingMicros: number;
  readonly currency: string;
  readonly rev: number;
}

export interface ReleaseProduct {
  readonly id: string;
  readonly status: string;
  readonly publishedVersionId?: string;
  /** From here on only in the second format. */
  readonly slug?: string;
  readonly kind?: string;
  readonly categoryId?: string;
  readonly sortOrder?: number;
}

export interface ReleaseCategory {
  readonly id: string;
  readonly slug: string;
  readonly labels: Readonly<Record<PageLanguage, string>>;
  readonly sortOrder: number;
}

/** Names one approved version. Its words stay in `page_content`. */
export interface ReleasePage {
  readonly key: string;
  readonly language: PageLanguage;
  readonly version: number;
  readonly checksum: string;
}

export interface ReleaseProductVersion {
  readonly id: string;
  readonly productId: string;
  readonly version: number;
  readonly checksum: string;
  readonly priceMinor: number;
  readonly currency: string;
  readonly languageCodes: readonly string[];
  readonly formDefinitionId?: string;
  readonly calculationPlanId?: string;
  readonly reportDefinitionId?: string;
  readonly pdfTemplateId?: string;
}

export interface ReleaseContent {
  readonly schema: number;
  readonly defaults: Record<string, unknown>;
  readonly sources: readonly ReleaseSource[];
  readonly flags: readonly FlagRecord[];
  readonly languages: readonly LanguageRecord[];
  readonly providers: readonly ProviderRecord[];
  readonly products: readonly ReleaseProduct[];
  readonly productVersions: readonly ReleaseProductVersion[];
  readonly mark?: ReleaseMark;
  readonly categories?: readonly ReleaseCategory[];
  readonly pages?: readonly ReleasePage[];
}

export interface ResolveTarget {
  readonly productId?: string;
  readonly productVersionId?: string;
}

export interface ResolvedConfig {
  readonly values: Record<string, unknown>;
  /** The winning revision for each key that came from a release source. */
  readonly applied: Record<string, ReleaseSource>;
}

export const configId = matching(/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,35}$/, "a row ID");
export const sha256Hex = matching(/^[0-9a-f]{64}$/, "a SHA-256 checksum");

export function revisionChecksum(
  input: Pick<ReleaseSource, "scope" | "scopeId" | "key" | "version" | "value" | "isPublic">,
): string {
  return digestCanonical({
    scope: input.scope,
    scopeId: input.scopeId,
    key: input.key,
    version: input.version,
    value: input.value,
    isPublic: input.isPublic,
  });
}

export function revisionRowId(
  scope: string,
  scopeId: string,
  key: string,
  version: number,
): string {
  return rowIdFrom("set_", `config-setting:${scope}:${scopeId}:${key}:${version}`);
}

const asIs = (value: unknown) => value;
const positive = integer(1, 2_147_483_647);
const configKey = (value: unknown, path: string) =>
  typeof value === "string" && getConfigKey(value) ? value : invalid(path, "unknown setting key");

const sourceShape = object({
  id: configId,
  scope: oneOf(CONFIG_SCOPES),
  scopeId: (value: unknown, path: string) => (value === "*" ? "*" : configId(value, path)),
  key: configKey,
  version: positive,
  checksum: sha256Hex,
  isPublic: boolean,
  value: asIs,
});

/** A release keeps retired products and unpublished versions out. */
const productShape = object(
  {
    id: configId,
    status: oneOf(["draft", "active", "paused"] as const),
    publishedVersionId: configId,
  },
  ["publishedVersionId"],
);

const siteProductShape = object(
  {
    id: configId,
    status: oneOf(["draft", "active", "paused"] as const),
    publishedVersionId: configId,
    slug: siteSlug,
    kind: oneOf(PRODUCT_KINDS),
    categoryId: configId,
    sortOrder: integer(0, 9999),
  },
  ["publishedVersionId", "categoryId"],
);
/** The name of a category in every language of the website. */
export const categoryLabels = object({ en: pageText(60), hi: pageText(60) });
const categoryShape = object({
  id: configId,
  slug: siteSlug,
  labels: categoryLabels,
  sortOrder: integer(0, 9999),
});
const pageShape = object({
  key: (value: unknown, path: string) =>
    typeof value === "string" && pageTypeOf(value) !== null
      ? value
      : invalid(path, "there is no such page"),
  language: oneOf(CONTENT_LANGUAGES),
  version: positive,
  checksum: sha256Hex,
});

/** Definition IDs are checked for form only: their tables belong to later phases. */
const productVersionShape = object(
  {
    id: configId,
    productId: configId,
    version: positive,
    checksum: sha256Hex,
    priceMinor: integer(0, 2_147_483_647),
    currency: oneOf(ALLOWED_CURRENCIES),
    languageCodes: list(languageCode, { max: 100, unique: true }),
    formDefinitionId: configId,
    calculationPlanId: configId,
    reportDefinitionId: configId,
    pdfTemplateId: configId,
  },
  ["formDefinitionId", "calculationPlanId", "reportDefinitionId", "pdfTemplateId"],
);

/** A source must be exactly what the draft workflow writes, value and visibility included. */
function validateSource(source: ReleaseSource, index: number): void {
  sourceShape(source, `sources[${index}]`);
  parseSetting(source.key, source.scope, source.value);
  if (source.isPublic && getConfigKey(source.key)!.publicAllowed !== true) {
    invalid(source.key, "may not be public");
  }
  const { scope, scopeId, key, version } = source;
  if (source.id !== revisionRowId(scope, scopeId, key, version)) {
    invalid(source.key, "revision ID does not match its scope, key and version");
  }
  if (source.checksum !== revisionChecksum(source)) {
    invalid(source.key, "revision checksum mismatch");
  }
}

/** Frozen control records hold exactly these fields. Their values are checked separately. */
function exactRecords(
  items: readonly unknown[],
  path: string,
  required: readonly string[],
  optional: readonly string[] = [],
): void {
  const fields = [...required, "rev", ...optional];
  const shape = object(
    Object.fromEntries(fields.map((f) => [f, f === "rev" ? integer(0, 2_147_483_647) : asIs])),
    optional,
  );
  items.forEach((item, i) => shape(item, `${path}[${i}]`));
}

function validateControlShapes(content: ReleaseContent): void {
  exactRecords(content.flags, "flags", ["flagKey", "scope", "scopeId", "isEnabled"]);
  exactRecords(
    content.languages,
    "languages",
    ["code", "englishName", "nativeName", "script", "direction", "fontKey", "status", "sortOrder"],
    ["fallbackCode"],
  );
  exactRecords(
    content.providers,
    "providers",
    ["providerKey", "kind", "adapterKey", "mode", "config", "spendCeilingMicros", "currency"],
    ["secretRef"],
  );
}

function validateCatalogue(content: ReleaseContent): void {
  const shape = content.schema === 1 ? productShape : siteProductShape;
  content.products.forEach((p, i) => shape(p, `products[${i}]`));
  content.productVersions.forEach((v, i) => productVersionShape(v, `productVersions[${i}]`));
  unique(content.products, "products", (p) => [p.id]);
  unique(content.productVersions, "productVersions", (v) => [v.id]);
  unique(content.productVersions, "productVersions", (v) => [v.productId, v.version]);

  const products = new Set(content.products.map((p) => p.id));
  const languages = new Set(content.languages.map((l) => l.code));
  for (const version of content.productVersions) {
    if (!products.has(version.productId)) invalid(version.id, "product is not in the release");
    if (version.languageCodes.some((code) => !languages.has(code))) {
      invalid(version.id, "unknown language code");
    }
  }
  for (const product of content.products) {
    if (product.publishedVersionId === undefined) continue;
    const version = content.productVersions.find((v) => v.id === product.publishedVersionId);
    // Only an active product can be ordered, so only it must resolve its version.
    if (!version && product.status === "active") {
      invalid(product.id, "published version is not available");
    }
    if (version && version.productId !== product.id) {
      invalid(product.id, "published version belongs to another product");
    }
  }
}

function validateSite(content: ReleaseContent): void {
  oneOf(RELEASE_MARKS)(content.mark, "mark");
  const categories = content.categories!;
  const pages = content.pages!;
  if (pages.length > MAX_RELEASE_PAGES) invalid("pages", "too many pages");
  categories.forEach((c, i) => categoryShape(c, `categories[${i}]`));
  pages.forEach((p, i) => pageShape(p, `pages[${i}]`));
  unique(categories, "categories", (c) => [c.id]);
  unique(categories, "categories", (c) => [c.slug]);
  unique(content.products, "products", (p) => [p.slug]);
  unique(pages, "pages", (p) => [p.key, p.language]);
  const known = new Set(categories.map((c) => c.id));
  for (const { id, categoryId } of content.products) {
    if (categoryId !== undefined && !known.has(categoryId)) {
      invalid(id, "its category is not in the release");
    }
  }
}

export function registryDefaults(): Record<string, unknown> {
  return Object.fromEntries(CONFIG_KEYS.map((d) => [d.key, structuredClone(d.defaultValue)]));
}

export function validateFlag(flag: Omit<FlagRecord, "rev">): void {
  oneOf(FLAG_KEYS)(flag.flagKey, "flag.flagKey");
  oneOf(FLAG_SCOPES)(flag.scope, "flag.scope");
  boolean(flag.isEnabled, "flag.isEnabled");
  if (flag.scope === "global") {
    if (flag.scopeId !== "*") invalid("flag.scopeId", "global flags use scopeId *");
  } else if (flag.scope === "language") {
    languageCode(flag.scopeId, "flag.scopeId");
  } else {
    matching(/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,35}$/, "a product ID")(flag.scopeId, "flag.scopeId");
  }
}

export function validateLanguage(language: Omit<LanguageRecord, "rev">): void {
  const path = `language.${language.code}`;
  languageCode(language.code, `${path}.code`);
  safeText(64, 1)(language.englishName, `${path}.englishName`);
  safeText(64, 1)(language.nativeName, `${path}.nativeName`);
  matching(/^[A-Z][a-z]{3}$/, "a script code")(language.script, `${path}.script`);
  oneOf(["ltr", "rtl"] as const)(language.direction, `${path}.direction`);
  slug(language.fontKey, `${path}.fontKey`);
  oneOf(["disabled", "in_review", "enabled"] as const)(language.status, `${path}.status`);
  integer(0, 9999)(language.sortOrder, `${path}.sortOrder`);
  if (language.fallbackCode !== undefined) {
    languageCode(language.fallbackCode, `${path}.fallbackCode`);
  }
}

/** Every fallback must exist, and following fallbacks must terminate. */
export function validateLanguageGraph(languages: readonly Omit<LanguageRecord, "rev">[]): void {
  const byCode = new Map(languages.map((l) => [l.code, l]));
  if (byCode.size !== languages.length) invalid("languages", "duplicate language code");
  for (const language of languages) {
    validateLanguage(language);
    const seen = new Set<string>();
    let next: string | undefined = language.code;
    while (next !== undefined) {
      if (seen.has(next)) invalid(`language.${language.code}`, "fallback cycle");
      seen.add(next);
      const current = byCode.get(next);
      if (!current) invalid(`language.${language.code}`, "fallback language does not exist");
      next = current.fallbackCode;
    }
  }
}

const providerConfig = object(
  {
    timeoutMs: integer(100, 60_000),
    maxRetries: integer(0, 5),
    modelLabel: matching(/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/, "a model label"),
  },
  ["timeoutMs", "maxRetries", "modelLabel"],
);

export function validateProvider(provider: Omit<ProviderRecord, "rev">): void {
  const path = `provider.${provider.providerKey}`;
  slug(provider.providerKey, `${path}.providerKey`);
  const kind: ProviderKind = oneOf(PROVIDER_KINDS)(provider.kind, `${path}.kind`);
  oneOf(REGISTERED_ADAPTERS[kind])(provider.adapterKey, `${path}.adapterKey`);
  // "live" is a schema value but no live adapter is registered or permitted.
  oneOf(["disabled", "mock"] as const)(provider.mode, `${path}.mode`);
  if (provider.secretRef !== undefined) {
    oneOf(KNOWN_SECRET_NAMES)(provider.secretRef, `${path}.secretRef`);
  }
  providerConfig(provider.config, `${path}.config`);
  fixed(0)(provider.spendCeilingMicros, `${path}.spendCeilingMicros`);
  oneOf(ALLOWED_CURRENCIES)(provider.currency, `${path}.currency`);
}

/** Defaults, then global, product and published product version, then mandatory limits. */
export function resolveConfig(content: ReleaseContent, target: ResolveTarget = {}): ResolvedConfig {
  const version = content.productVersions.find((v) => v.id === target.productVersionId);
  const productId = target.productId ?? version?.productId;
  const layers: [ConfigScope, string | undefined][] = [
    ["global", "*"],
    ["product", productId],
    // Only published versions are captured in a release.
    ["product_version", version && version.productId === productId ? version.id : undefined],
  ];

  const values: Record<string, unknown> = {
    ...registryDefaults(),
    ...structuredClone(content.defaults),
  };
  const applied: Record<string, ReleaseSource> = {};
  for (const [scope, scopeId] of layers) {
    if (scopeId === undefined) continue;
    for (const source of content.sources) {
      if (source.scope !== scope || source.scopeId !== scopeId) continue;
      values[source.key] = structuredClone(source.value);
      applied[source.key] = source;
    }
  }
  return { values: enforceMandatory(values), applied };
}

function validateResolved(content: ReleaseContent, target: ResolveTarget): void {
  const { values } = resolveConfig(content, target);
  const label = target.productVersionId ?? target.productId ?? "global";
  const policy = values["language.policy"] as { offered: string[] };
  const enabled = new Set(
    content.languages.filter((l) => l.status === "enabled").map((l) => l.code),
  );
  for (const code of policy.offered) {
    if (!enabled.has(code)) invalid(`${label}.language.policy`, `language "${code}" not enabled`);
  }

  const version = content.productVersions.find((v) => v.id === target.productVersionId);
  if (!version) return;
  const money = values["commerce.currencies"] as { supported: string[] };
  if (!money.supported.includes(version.currency)) {
    invalid(`${label}.currency`, "product currency is not supported");
  }
  if (version.priceMinor > (values["commerce.maxPriceMinor"] as number)) {
    invalid(`${label}.priceMinor`, "price exceeds the configured maximum");
  }
  if (
    version.languageCodes.length > 0 &&
    !version.languageCodes.some((code) => policy.offered.includes(code))
  ) {
    invalid(`${label}.language.policy`, "no language shared with the product version");
  }
}

const RELEASE_LISTS = [
  "sources",
  "flags",
  "languages",
  "providers",
  "products",
  "productVersions",
] as const;
const SITE_LISTS = ["categories", "pages"] as const;

/** Frozen defaults must hold exactly the registered keys, each passing its own parser. */
function validateDefaults(defaults: unknown, schema: number): void {
  if (!isPlainObject(defaults)) return invalid("defaults", "expected a plain object");
  const registered = CONFIG_KEYS.filter((def) => def.since <= schema);
  for (const key of Object.keys(defaults)) {
    if (!registered.some((def) => def.key === key)) {
      invalid(`defaults.${key}`, "unknown setting key");
    }
  }
  for (const def of registered) {
    if (!Object.hasOwn(defaults, def.key)) invalid(`defaults.${def.key}`, "missing default");
    def.parse(defaults[def.key], `defaults.${def.key}`);
  }
}

function unique<T>(items: readonly T[], path: string, identity: (item: T) => unknown[]): void {
  const seen = new Set<string>();
  for (const item of items) {
    const id = JSON.stringify(identity(item));
    if (seen.has(id)) invalid(path, "duplicate entry");
    seen.add(id);
  }
}

export function validateReleaseContent(content: ReleaseContent): void {
  if (!isPlainObject(content)) invalid("release", "expected a plain object");
  const { schema } = content;
  if (schema !== 1 && schema !== RELEASE_SCHEMA_VERSION) {
    invalid("schema", "unsupported release schema");
  }
  const lists = schema === 1 ? RELEASE_LISTS : [...RELEASE_LISTS, ...SITE_LISTS];
  const sections = ["schema", "defaults", ...(schema === 1 ? [] : ["mark"]), ...lists] as string[];
  for (const key of Object.keys(content)) {
    if (!sections.includes(key)) invalid(key, "unknown release section");
  }
  for (const key of lists) {
    if (!Array.isArray(content[key])) invalid(key, "expected a list");
  }
  validateDefaults(content.defaults, schema);
  validateControlShapes(content);
  unique(content.flags, "flags", (f) => [f.flagKey, f.scope, f.scopeId]);
  unique(content.providers, "providers", (p) => [p.providerKey]);
  validateLanguageGraph(content.languages);
  content.flags.forEach(validateFlag);
  content.providers.forEach(validateProvider);
  validateCatalogue(content);
  if (schema !== 1) validateSite(content);

  const productIds = new Set(content.products.map((p) => p.id));
  const versionIds = new Set(content.productVersions.map((v) => v.id));
  const seen = new Set<string>();
  content.sources.forEach(validateSource);
  for (const { key } of content.sources) {
    if (getConfigKey(key)!.since > schema) invalid(key, "unknown setting key");
  }
  unique(content.sources, "sources", (s) => [s.id]);
  for (const source of content.sources) {
    const slot = `${source.scope}|${source.scopeId}|${source.key}`;
    if (seen.has(slot)) invalid(source.key, "two revisions for the same scope and key");
    seen.add(slot);
    const exists =
      source.scope === "global"
        ? source.scopeId === "*"
        : source.scope === "product"
          ? productIds.has(source.scopeId)
          : versionIds.has(source.scopeId);
    if (!exists) invalid(source.key, `scope "${source.scope}" target is not published`);
  }
  for (const product of content.products) {
    validateResolved(content, { productId: product.id });
  }
  validateResolved(content, {});
  for (const version of content.productVersions) {
    validateResolved(content, { productId: version.productId, productVersionId: version.id });
  }
}

/** Needs registry approval AND the revision's isPublic flag. Everything else is omitted. */
export function projectPublic(
  content: ReleaseContent,
  target: ResolveTarget = {},
): Record<string, unknown> {
  const { values, applied } = resolveConfig(content, target);
  const out: Record<string, unknown> = {};
  for (const [key, source] of Object.entries(applied)) {
    if (getConfigKey(key)?.publicAllowed === true && source.isPublic === true) {
      out[key] = values[key];
    }
  }
  return out;
}
