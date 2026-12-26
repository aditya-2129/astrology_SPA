/**
 * Published configuration with a revision-aware cache. The head activation is
 * read on every call, so a publish or rollback by another process is seen at
 * once. Releases are immutable, so their content can be cached.
 */
import {
  AppError,
  configId,
  isPlainObject,
  projectPublic,
  resolveConfig,
  sha256Hex,
  type ProviderRecord,
  type ReleaseContent,
  type ResolveTarget,
} from "@arthaveda/core";
import type { RowStore } from "../store/port.ts";
import { readLiveControls, rowToProduct } from "./configuration-live.ts";
import { readActivation, readHead } from "./configuration-rows.ts";
import { loadRelease } from "./configuration.ts";

/** Why a new order is refused, so callers can tell the reasons apart. */
export const ORDER_REFUSALS = Object.freeze({
  product: "Product is not available",
  notPublished: "Product version is not the published one",
  version: "Product version is not available",
  language: "Language is not available",
  ordering: "Ordering is disabled",
});

export interface LoadedRelease {
  readonly releaseNumber: number;
  readonly checksum: string;
  readonly content: ReleaseContent;
}

export interface ConfigurationPins {
  readonly activation: number;
  readonly releaseNumber: number;
  readonly releaseChecksum: string;
  readonly productVersion: { readonly id: string; readonly checksum: string };
  readonly sources: readonly {
    readonly id: string;
    readonly version: number;
    readonly checksum: string;
  }[];
}

const MAX_CACHED_RELEASES = 8;

/** Cached releases are shared by every caller, so nothing reachable from one may change. */
export function deepFreeze<T>(value: T): T {
  if (typeof value === "object" && value !== null) {
    for (const entry of Object.values(value)) deepFreeze(entry);
    Object.freeze(value);
  }
  return value;
}

const corruptPins = (reason: string) => new AppError("invalid", reason, "config_corrupt");

const exactKeys = (value: unknown, keys: readonly string[]): value is Record<string, unknown> =>
  isPlainObject(value) &&
  Object.keys(value).length === keys.length &&
  keys.every((k) => Object.hasOwn(value, k));

const passes = (parse: (value: unknown, path: string) => unknown, value: unknown) => {
  try {
    parse(value, "pins");
    return true;
  } catch {
    return false;
  }
};

const isCount = (value: unknown) => Number.isSafeInteger(value) && (value as number) >= 1;

/** Pins come from a stored snapshot, so their shape is not assumed. */
function assertPinShape(pins: unknown): asserts pins is ConfigurationPins {
  const fields = [
    "activation",
    "releaseNumber",
    "releaseChecksum",
    "productVersion",
    "sources",
  ] as const;
  if (
    !exactKeys(pins, fields) ||
    !isCount(pins.activation) ||
    !isCount(pins.releaseNumber) ||
    !passes(sha256Hex, pins.releaseChecksum) ||
    !exactKeys(pins.productVersion, ["id", "checksum"]) ||
    !passes(configId, pins.productVersion.id) ||
    !passes(sha256Hex, pins.productVersion.checksum) ||
    !Array.isArray(pins.sources) ||
    !pins.sources.every(
      (s: unknown) =>
        exactKeys(s, ["id", "version", "checksum"]) &&
        passes(configId, s.id) &&
        isCount(s.version) &&
        passes(sha256Hex, s.checksum),
    )
  ) {
    throw corruptPins("Configuration pins are malformed");
  }
}

export function createConfigurationReader(deps: { store: RowStore }) {
  const { store } = deps;
  const cache = new Map<number, LoadedRelease>();

  async function release(releaseNumber: number): Promise<LoadedRelease> {
    const cached = cache.get(releaseNumber);
    if (cached) {
      // Move to the newest position so current reads are not evicted by old pins.
      cache.delete(releaseNumber);
      cache.set(releaseNumber, cached);
      return cached;
    }
    const { content, checksum } = await loadRelease(store, releaseNumber);
    const loaded = deepFreeze({ releaseNumber, checksum, content });
    cache.set(releaseNumber, loaded);
    if (cache.size > MAX_CACHED_RELEASES) cache.delete(cache.keys().next().value!);
    return loaded;
  }

  async function current() {
    const head = await readHead(store);
    if (head?.releaseNumber == null) {
      throw new AppError("unavailable", "No published configuration");
    }
    const loaded = await release(head.releaseNumber);
    if (loaded.checksum !== head.releaseChecksum) {
      throw new AppError("invalid", "Release checksum mismatch", "config_corrupt");
    }
    return { ...loaded, activation: head.activation };
  }

  /** Settings approved for public display. Drafts are never part of a release. */
  async function publicView(target: ResolveTarget = {}) {
    const { releaseNumber, content } = await current();
    const settings = projectPublic(content, target);
    const policy = settings["language.policy"] as
      { default: string; offered: string[] } | undefined;
    if (policy) {
      // A language disabled since publication is no longer advertised.
      const live = (await readLiveControls(store)).languages;
      const offered = policy.offered.filter((code) =>
        live.some((l) => l.code === code && l.status === "enabled"),
      );
      if (offered.length === 0) delete settings["language.policy"];
      else {
        const preferred = offered.includes(policy.default) ? policy.default : offered[0]!;
        settings["language.policy"] = { default: preferred, offered };
      }
    }
    return { releaseNumber, settings };
  }

  /**
   * Everything a new order needs. Live flags, languages, providers and catalogue
   * status can only take permission away. Any failed read refuses the order.
   */
  async function forNewOrder(input: {
    productId: string;
    productVersionId?: string;
    languageCode: string;
  }) {
    const { activation, releaseNumber, checksum, content } = await current();
    const live = await readLiveControls(store);
    const refuse = (reason: string): never => {
      throw new AppError("invalid", reason, "config_refused");
    };

    const product = content.products.find((p) => p.id === input.productId);
    const versionId = product?.publishedVersionId;
    const version = content.productVersions.find(
      (v) => v.id === versionId && v.productId === input.productId,
    );
    if (!product || product.status !== "active" || !version) {
      return refuse(ORDER_REFUSALS.product);
    }
    if (input.productVersionId !== undefined && input.productVersionId !== version.id) {
      return refuse(ORDER_REFUSALS.notPublished);
    }

    const liveProductRow = await store.get("products", product.id);
    const liveVersionRow = await store.get("product_versions", version.id);
    if (!liveProductRow || rowToProduct(liveProductRow).status !== "active") {
      return refuse(ORDER_REFUSALS.product);
    }
    if (liveVersionRow?.status !== "published" || liveVersionRow.checksum !== version.checksum) {
      return refuse(ORDER_REFUSALS.version);
    }

    const { values, applied } = resolveConfig(content, {
      productId: product.id,
      productVersionId: version.id,
    });

    const code = input.languageCode;
    const offered = (values["language.policy"] as { offered: string[] }).offered;
    const enabled = (list: ReleaseContent["languages"]) =>
      list.some((l) => l.code === code && l.status === "enabled");
    if (
      !offered.includes(code) ||
      !enabled(content.languages) ||
      !enabled(live.languages) ||
      (version.languageCodes.length > 0 && !version.languageCodes.includes(code))
    ) {
      return refuse(ORDER_REFUSALS.language);
    }

    const flagAllows = (flags: ReleaseContent["flags"], flagKey: string) => {
      const applicable = flags.filter(
        (f) =>
          f.flagKey === flagKey &&
          (f.scope === "global" ||
            (f.scope === "product" && f.scopeId === product.id) ||
            (f.scope === "language" && f.scopeId === code)),
      );
      return applicable.some((f) => f.scope === "global") && applicable.every((f) => f.isEnabled);
    };
    const flags = Object.fromEntries(
      [...new Set(content.flags.map((f) => f.flagKey))].map((key) => [
        key,
        flagAllows(content.flags, key) && flagAllows(live.flags, key),
      ]),
    );
    if (flags["ordering.enabled"] !== true) return refuse(ORDER_REFUSALS.ordering);

    const providers: ProviderRecord[] = content.providers.map((frozen) => {
      const now = live.providers.find((p) => p.providerKey === frozen.providerKey);
      const mock = frozen.mode === "mock" && now?.mode === "mock";
      return { ...frozen, mode: mock ? "mock" : "disabled" };
    });

    const pins: ConfigurationPins = {
      activation,
      releaseNumber,
      releaseChecksum: checksum,
      productVersion: { id: version.id, checksum: version.checksum },
      sources: Object.values(applied)
        .map((s) => ({ id: s.id, version: s.version, checksum: s.checksum }))
        .sort((a, b) => (a.id < b.id ? -1 : 1)),
    };
    return { version, values, flags, providers, pins };
  }

  /**
   * The settings an existing order was created with, whatever is active now.
   * Every pin is checked against the immutable release. Nothing falls back to
   * the latest configuration.
   */
  async function forPins(productId: string, pins: ConfigurationPins) {
    assertPinShape(pins);
    const loaded = await release(pins.releaseNumber);
    if (loaded.checksum !== pins.releaseChecksum) {
      throw corruptPins("Pinned release checksum mismatch");
    }
    // A publish activation has the release's own number, which loading verified.
    // A rollback or retirement does not, so its record is read.
    if (pins.activation !== pins.releaseNumber) {
      const record = await readActivation(store, pins.activation);
      if (
        record?.releaseNumber !== pins.releaseNumber ||
        record.releaseChecksum !== pins.releaseChecksum
      ) {
        throw corruptPins("Pinned activation does not use the pinned release");
      }
    }
    const version = loaded.content.productVersions.find((v) => v.id === pins.productVersion.id);
    const product = loaded.content.products.find((p) => p.id === productId);
    if (
      version?.productId !== productId ||
      version.checksum !== pins.productVersion.checksum ||
      product?.publishedVersionId !== version.id
    ) {
      throw corruptPins("Pinned product version mismatch");
    }

    const { values, applied } = resolveConfig(loaded.content, {
      productId,
      productVersionId: version.id,
    });
    const expected = new Map(Object.values(applied).map((s) => [s.id, s]));
    const pinned = new Set(pins.sources.map((s) => s.id));
    if (pinned.size !== pins.sources.length || pinned.size !== expected.size) {
      throw corruptPins("Pinned sources are missing, extra or repeated");
    }
    for (const pin of pins.sources) {
      const source = expected.get(pin.id);
      if (source?.version !== pin.version || source.checksum !== pin.checksum) {
        throw corruptPins("Pinned source does not match the pinned release");
      }
    }
    return values;
  }

  return { current, publicView, forNewOrder, forPins };
}

export type ConfigurationReader = ReturnType<typeof createConfigurationReader>;
