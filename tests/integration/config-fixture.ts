import { createFixedClock, createSeededIdSource } from "@arthaveda/core";
import {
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

/** A seeded store. `publishSeed` also makes activation 1. */
export async function fixture(options: { publishSeed?: boolean } & MemoryRowStoreOptions = {}) {
  const store = new MemoryRowStore({ now: () => NOW, ...options });
  await seedSyntheticFixtures(store);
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
