/**
 * Seeds non-secret configuration. Everything is validated before the first
 * write, and an existing row is never overwritten, so customisations survive.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  AppError,
  canonicalJson,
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
} from "@arthaveda/database";

export const DEFAULT_CONFIG_SEED = resolve(
  import.meta.dirname,
  "../../../content/configuration/seed.json",
);
const SEED_ACTOR = "seed";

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

export function validateConfigurationSeed(seed: ConfigurationSeed): void {
  const sections = ["languages", "flags", "providers", "settings"] as const;
  if (!isPlainObject(seed) || sections.some((s) => !Array.isArray(seed[s]))) {
    throw new AppError("invalid", "Configuration seed is missing a section");
  }
  validateLanguageGraph(seed.languages);
  seed.flags.forEach(validateFlag);
  seed.providers.forEach(validateProvider);
  for (const s of seed.settings) parseSetting(s.key, "global", s.value);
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
  validateConfigurationSeed(seed);
  const repo = createConfigurationRepository({ store });
  const result: ConfigSeedResult = {
    created: [],
    unchanged: [],
    preserved: [],
    awaitingPublish: [],
  };

  const live = await readLiveControls(store);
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
    const rows = await store.list("settings", {
      filters: [
        { field: "scope", op: "eq", value: "global" },
        { field: "scopeId", op: "eq", value: "*" },
        { field: "settingKey", op: "eq", value: setting.key },
      ],
      orderBy: { field: "version", direction: "desc" },
      limit: 1,
    });
    const latest = rows[0];
    if (!latest) {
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
    let revision = await repo.getRevision(latest.$id);
    const matches =
      canonicalJson(revision.value) === canonicalJson(setting.value) &&
      revision.isPublic === setting.isPublic;
    // Finish a seed that stopped between draft and submit.
    if (matches && revision.status === "draft" && latest.updatedBy === SEED_ACTOR) {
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
