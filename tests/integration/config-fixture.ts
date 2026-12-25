import { createFixedClock, createSeededIdSource } from "@arthaveda/core";
import {
  DHAN_YOG_CONTENT,
  MemoryRowStore,
  SYNTHETIC_PRODUCT_ID,
  createConfigurationReader,
  createConfigurationRepository,
  createConfiguredOrders,
  type MemoryRowStoreOptions,
  type ReleaseChange,
  type RowStore,
} from "@arthaveda/database";
import { seedConfiguration, seedSyntheticFixtures } from "@arthaveda/infrastructure";
import { PUBLISHED, publishedDefinitions, withDefinitions } from "./published-fixture.ts";

export const actorId = "test-admin";
export const NOW = "2026-12-23T12:00:00.000Z";

export function repositories(store: RowStore) {
  const clock = createFixedClock(NOW);
  const repo = createConfigurationRepository({ store, clock });
  const reader = createConfigurationReader({ store });
  const orders = createConfiguredOrders({
    store,
    reader,
    clock,
    idSource: createSeededIdSource("cfg"),
  });
  return { repo, reader, orders };
}

let requests = 0;
export const nextKey = (label = "cfg") =>
  `${label}-request-${String((requests += 1)).padStart(8, "0")}`;

export async function publish(
  repo: ReturnType<typeof createConfigurationRepository>,
  change: ReleaseChange,
  idempotencyKey = nextKey(),
) {
  const preview = await repo.preview(change);
  return repo.publish({
    ...change,
    expectedActivation: preview.expectedActivation,
    approvedChecksum: preview.checksum,
    idempotencyKey,
    actorId,
  });
}

export async function reviewed(
  repo: ReturnType<typeof createConfigurationRepository>,
  key: string,
  value: unknown,
  options: {
    scope?: "global" | "product" | "product_version";
    scopeId?: string;
    isPublic?: boolean;
  } = {},
) {
  const draft = await repo.createDraft({
    scope: options.scope ?? "global",
    scopeId: options.scopeId ?? "*",
    key,
    value,
    isPublic: options.isPublic ?? false,
    actorId,
  });
  return repo.submitForReview({ id: draft.id, expectedRev: draft.rev, actorId });
}

async function productStart(start: MemoryRowStoreOptions["start"], ids?: object) {
  const store = new MemoryRowStore({ now: () => NOW, ...(start ? { start } : {}) });
  await seedSyntheticFixtures(store);
  await withDefinitions(
    store,
    ids ?? (await publishedDefinitions(store, 1, undefined, DHAN_YOG_CONTENT, "dhan_yog")).ids,
  );
  const { tables, ...rest } = store.snapshot();
  return { ...rest, tables: { ...tables, audit_logs: {} } };
}
/** The made-up product with its definitions and texts, so that it can be ordered. */
const FOR_SALE = await productStart(PUBLISHED.start, PUBLISHED.definitions.ids);
/** The same product with the real names, before any text is published. */
export const WITHOUT_TEXTS = await productStart(undefined);

interface FixtureOptions extends MemoryRowStoreOptions {
  readonly publishSeed?: boolean;
  readonly forSale?: boolean;
}

/** A seeded store. `publishSeed` also makes activation 1. */
export async function fixture(options: FixtureOptions = {}) {
  const start = options.forSale ? { start: FOR_SALE } : {};
  const store = new MemoryRowStore({ now: () => NOW, ...start, ...options });
  if (!options.forSale && !options.start) await seedSyntheticFixtures(store);
  const seeded = await seedConfiguration(store);
  const all = repositories(store);
  if (options.publishSeed !== false) {
    await publish(all.repo, { include: seeded.awaitingPublish });
  }
  return { store, seeded, ...all };
}

export const orderInput = (idempotencyKey = nextKey("order")) => ({
  idempotencyKey,
  productId: SYNTHETIC_PRODUCT_ID,
  languageCode: "en",
});

export const settingRows = (store: RowStore, settingKey: string) =>
  store.list("settings", {
    filters: [{ field: "settingKey", op: "eq", value: settingKey }],
    limit: 100,
  });
