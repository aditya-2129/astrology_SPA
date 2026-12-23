/** Compiled release shape, dependency validation, precedence and public projection. */
import {
  ALLOWED_CURRENCIES,
  CONFIG_KEYS,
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
  matching,
  object,
  oneOf,
  safeText,
} from "./validate.ts";

export const RELEASE_SCHEMA_VERSION = 1;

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

/** Frozen defaults must hold exactly the registered keys, each passing its own parser. */
function validateDefaults(defaults: unknown): void {
  if (!isPlainObject(defaults)) return invalid("defaults", "expected a plain object");
  for (const key of Object.keys(defaults)) {
    if (!getConfigKey(key)) invalid(`defaults.${key}`, "unknown setting key");
  }
  for (const def of CONFIG_KEYS) {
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
  if (content.schema !== RELEASE_SCHEMA_VERSION) invalid("schema", "unsupported release schema");
  for (const key of RELEASE_LISTS) {
    if (!Array.isArray(content[key])) invalid(key, "expected a list");
  }
  validateDefaults(content.defaults);
  unique(content.flags, "flags", (f) => [f.flagKey, f.scope, f.scopeId]);
  unique(content.providers, "providers", (p) => [p.providerKey]);
  unique(content.products, "products", (p) => [p.id]);
  unique(content.productVersions, "productVersions", (v) => [v.id]);
  unique(content.productVersions, "productVersions", (v) => [v.productId, v.version]);
  validateLanguageGraph(content.languages);
  content.flags.forEach(validateFlag);
  content.providers.forEach(validateProvider);

  const productIds = new Set(content.products.map((p) => p.id));
  const versionIds = new Set(content.productVersions.map((v) => v.id));
  const seen = new Set<string>();
  for (const source of content.sources) {
    parseSetting(source.key, source.scope, source.value);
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
