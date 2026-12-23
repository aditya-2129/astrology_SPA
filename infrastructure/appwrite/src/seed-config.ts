/**
 * Seeds non-secret configuration. The whole seed, and how it fits the existing
 * rows, is checked before the first write, so a rejected seed writes nothing.
 * Writes are separate transactions: an infrastructure failure can leave part of
 * a valid seed behind, and running it again completes it. An existing row is
 * never overwritten, so customisations survive.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  AppError,
  canonicalJson,
  getConfigKey,
  isPlainObject,
  parseSetting,
  validateFlag,
  validateLanguageGraph,
  validateProvider,
  type FlagRecord,
  type LanguageRecord,
  type ProviderRecord,
} from "@arthaveda/core";
import {
  createConfigurationRepository,
  flagRowId,
  readLiveControls,
  type RowStore,
  type SettingRevision,
} from "@arthaveda/database";

export const DEFAULT_CONFIG_SEED = resolve(
  import.meta.dirname,
  "../../../content/configuration/seed.json",
);
export const SEED_ACTOR = "seed";

export interface ConfigurationSeed {
  readonly languages: readonly Omit<LanguageRecord, "rev">[];
  readonly flags: readonly Omit<FlagRecord, "rev">[];
  readonly providers: readonly Omit<ProviderRecord, "rev">[];
  readonly settings: readonly {
    readonly key: string;
    readonly value: unknown;
    readonly isPublic: boolean;
  }[];
}

export function loadConfigurationSeed(path: string = DEFAULT_CONFIG_SEED): ConfigurationSeed {
  return JSON.parse(readFileSync(path, "utf8")) as ConfigurationSeed;
}

const SECTION_FIELDS = {
  languages: [
    "code",
    "englishName",
    "nativeName",
    "script",
    "direction",
    "fontKey",
    "fallbackCode",
    "status",
    "sortOrder",
  ],
  flags: ["flagKey", "scope", "scopeId", "isEnabled"],
  providers: [
    "providerKey",
    "kind",
    "adapterKey",
    "mode",
    "secretRef",
    "config",
    "spendCeilingMicros",
    "currency",
  ],
  // Settings are always global: a "scope" field is refused rather than ignored.
  settings: ["key", "value", "isPublic"],
} as const;
const MAX_SETTING_CHARS = 16_000;

function reject(path: string, reason: string): never {
  throw new AppError("invalid", `Invalid configuration seed at "${path}": ${reason}`);
}

function assertUnique<T>(items: readonly T[], path: string, identity: (item: T) => string): void {
  const seen = new Set<string>();
  for (const item of items) {
    const id = identity(item);
    if (seen.has(id)) reject(path, `duplicate "${id}"`);
    seen.add(id);
  }
}

/** Everything that can be decided from the seed alone. */
export function validateConfigurationSeed(seed: ConfigurationSeed): void {
  const sections = Object.keys(SECTION_FIELDS) as (keyof typeof SECTION_FIELDS)[];
  if (!isPlainObject(seed) || sections.some((s) => !Array.isArray(seed[s]))) {
    throw new AppError("invalid", "Configuration seed is missing a section");
  }
  for (const name of Object.keys(seed)) {
    if (!Object.hasOwn(SECTION_FIELDS, name)) reject(name, "unknown section");
  }
  for (const section of sections) {
    const allowed: readonly string[] = SECTION_FIELDS[section];
    for (const [i, entry] of (seed[section] as readonly unknown[]).entries()) {
      if (!isPlainObject(entry)) reject(`${section}[${i}]`, "expected a plain object");
      const extra = Object.keys(entry as object).find((k) => !allowed.includes(k));
      if (extra !== undefined) reject(`${section}[${i}].${extra}`, "unknown field");
    }
  }

  validateLanguageGraph(seed.languages);
  seed.flags.forEach(validateFlag);
  seed.providers.forEach(validateProvider);
  assertUnique(seed.flags, "flags", (f) => `${f.flagKey}:${f.scope}:${f.scopeId}`);
  assertUnique(seed.providers, "providers", (p) => p.providerKey);
  assertUnique(seed.settings, "settings", (s) => s.key);

  for (const s of seed.settings) {
    parseSetting(s.key, "global", s.value);
    if (typeof s.isPublic !== "boolean") reject(s.key, "isPublic must be a boolean");
    if (s.isPublic && getConfigKey(s.key)!.publicAllowed !== true) {
      reject(s.key, "may not be public");
    }
    if (canonicalJson(s.value).length > MAX_SETTING_CHARS) reject(s.key, "value is too large");
    if (s.key === "language.policy") {
      const enabled = seed.languages.filter((l) => l.status === "enabled").map((l) => l.code);
      const { offered } = s.value as { offered: string[] };
      if (offered.some((code) => !enabled.includes(code))) {
        reject(s.key, "offers a language the seed does not enable");
      }
    }
  }
}

/**
 * Reads everything the writes depend on and checks the seed against it. A
 * damaged existing row or a broken relationship is found before any write.
 */
async function preflight(store: RowStore, seed: ConfigurationSeed) {
  validateConfigurationSeed(seed);
  const repo = createConfigurationRepository({ store });
  const live = await readLiveControls(store);

  // Existing rows are preserved, not repaired, so a damaged one stops the seed.
  live.flags.forEach(validateFlag);
  live.providers.forEach(validateProvider);
  validateLanguageGraph(live.languages);

  // Replay the inserts in file order: each must leave a valid fallback graph.
  const languages: Omit<LanguageRecord, "rev">[] = [...live.languages];
  for (const language of seed.languages) {
    if (languages.some((l) => l.code === language.code)) continue;
    languages.push(language);
    validateLanguageGraph(languages);
  }
  for (const flag of seed.flags) {
    const label = `flag:${flag.flagKey}:${flag.scope}:${flag.scopeId}`;
    if (flag.scope === "language" && !languages.some((l) => l.code === flag.scopeId)) {
      reject(label, "language does not exist");
    }
    if (flag.scope === "product") {
      const product = await store.get("products", flag.scopeId);
      if (!["draft", "active", "paused"].includes(product?.status as string)) {
        reject(label, "product is not available");
      }
    }
  }

  const settings = new Map<string, { revision: SettingRevision; updatedBy: unknown }>();
  for (const { key } of seed.settings) {
    const rows = await store.list("settings", {
      filters: [
        { field: "scope", op: "eq", value: "global" },
        { field: "scopeId", op: "eq", value: "*" },
        { field: "settingKey", op: "eq", value: key },
      ],
      orderBy: { field: "version", direction: "desc" },
      limit: 1,
    });
    const latest = rows[0];
    if (latest) {
      settings.set(key, {
        revision: await repo.getRevision(latest.$id),
        updatedBy: latest.updatedBy,
      });
    }
  }
  return { repo, live, settings };
}

export interface ConfigSeedResult {
  readonly created: string[];
  readonly unchanged: string[];
  /** Existing rows that differ from the seed. They are left alone. */
  readonly preserved: string[];
  /** Seeded or earlier revisions of global settings that are waiting for publication. */
  readonly awaitingPublish: string[];
}

export async function seedConfiguration(
  store: RowStore,
  seed: ConfigurationSeed = loadConfigurationSeed(),
): Promise<ConfigSeedResult> {
  const { repo, live, settings } = await preflight(store, seed);
  const result: ConfigSeedResult = {
    created: [],
    unchanged: [],
    preserved: [],
    awaitingPublish: [],
  };

  // Both directions: a field only the operator added is a customisation too.
  const same = (existing: object, wanted: object) => {
    const current = existing as Record<string, unknown>;
    const target = wanted as Record<string, unknown>;
    return [...new Set([...Object.keys(current), ...Object.keys(target)])].every(
      (k) => k === "rev" || canonicalJson(current[k] ?? null) === canonicalJson(target[k] ?? null),
    );
  };
  const note = (label: string, existing: object, wanted: object) =>
    result[same(existing, wanted) ? "unchanged" : "preserved"].push(label);

  // Fallback targets must exist first, so insert in file order.
  for (const language of seed.languages) {
    const label = `language:${language.code}`;
    const existing = live.languages.find((l) => l.code === language.code);
    if (existing) note(label, existing, language);
    else {
      await repo.setLanguage(language, { expectedRev: null });
      result.created.push(label);
    }
  }
  for (const flag of seed.flags) {
    const label = `flag:${flag.flagKey}:${flag.scope}:${flag.scopeId}`;
    // Compare the record, not the raw row, which also carries write metadata.
    const existing = live.flags.find((f) => flagRowId(f) === flagRowId(flag));
    if (existing) note(label, existing, flag);
    else {
      await repo.setFlag(flag, { expectedRev: null, actorId: SEED_ACTOR });
      result.created.push(label);
    }
  }
  for (const provider of seed.providers) {
    const label = `provider:${provider.providerKey}`;
    const existing = live.providers.find((p) => p.providerKey === provider.providerKey);
    if (existing) note(label, existing, provider);
    else {
      await repo.setProvider(provider, { expectedRev: null });
      result.created.push(label);
    }
  }
  for (const setting of seed.settings) {
    const label = `setting:${setting.key}`;
    const existing = settings.get(setting.key);
    if (!existing) {
      const draft = await repo.createDraft({
        scope: "global",
        scopeId: "*",
        key: setting.key,
        value: setting.value,
        isPublic: setting.isPublic,
        actorId: SEED_ACTOR,
      });
      await repo.submitForReview({ id: draft.id, expectedRev: draft.rev, actorId: SEED_ACTOR });
      result.created.push(label);
      result.awaitingPublish.push(draft.id);
      continue;
    }
    let { revision } = existing;
    const matches =
      canonicalJson(revision.value) === canonicalJson(setting.value) &&
      revision.isPublic === setting.isPublic;
    // Finish a seed that stopped between draft and submit.
    if (matches && revision.status === "draft" && existing.updatedBy === SEED_ACTOR) {
      revision = await repo.submitForReview({
        id: revision.id,
        expectedRev: revision.rev,
        actorId: SEED_ACTOR,
      });
    }
    result[matches ? "unchanged" : "preserved"].push(label);
    if (revision.status === "in_review") result.awaitingPublish.push(revision.id);
  }
  return result;
}
