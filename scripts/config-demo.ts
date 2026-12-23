/**
 * Offline demonstration on an in-memory store: publish, change and roll back a
 * business setting in one process, and show that earlier orders keep theirs.
 */
import {
  MemoryRowStore,
  SYNTHETIC_PRODUCT_ID,
  createConfigurationReader,
  createConfigurationRepository,
  createConfiguredOrders,
} from "@arthaveda/database";
import { seedConfiguration, seedSyntheticFixtures } from "@arthaveda/infrastructure";

const store = new MemoryRowStore();
const repo = createConfigurationRepository({ store });
const reader = createConfigurationReader({ store });
const orders = createConfiguredOrders({ store, reader });
const actorId = "demo-operator";

await seedSyntheticFixtures(store);
const { awaitingPublish } = await seedConfiguration(store);

async function publish(include: readonly string[], idempotencyKey: string) {
  const preview = await repo.preview({ include });
  return repo.publish({
    include,
    expectedActivation: preview.expectedActivation,
    approvedChecksum: preview.checksum,
    idempotencyKey,
    actorId,
  });
}

async function order(idempotencyKey: string) {
  const { order: created } = await orders.create({
    idempotencyKey,
    productId: SYNTHETIC_PRODUCT_ID,
    languageCode: "en",
  });
  return created.$id;
}

async function show(step: string, orderIds: readonly string[]) {
  const { settings, releaseNumber } = await reader.publicView();
  const retries = async (id: string) =>
    ((await orders.settingsFor(id))["retry.jobs"] as { maxAttempts: number }).maxAttempts;
  console.log(step, {
    activeRelease: releaseNumber,
    notice: settings["site.notice"],
    orderMaxAttempts: await Promise.all(orderIds.map(retries)),
  });
}

const first = await publish(awaitingPublish, "demo-publish-initial-0001");
const before = await order("demo-order-before-change-01");
await show("1. published", [before]);

const changes: string[] = [];
for (const [key, value, isPublic] of [
  ["site.notice", "Changed notice. Sample data only.", true],
  ["retry.jobs", { maxAttempts: 2, baseBackoffSeconds: 60, maxBackoffSeconds: 600 }, false],
] as const) {
  const draft = await repo.createDraft({
    scope: "global",
    scopeId: "*",
    key,
    value,
    isPublic,
    actorId,
  });
  await repo.submitForReview({ id: draft.id, expectedRev: draft.rev, actorId });
  changes.push(draft.id);
}
await publish(changes, "demo-publish-change-00001");
const during = await order("demo-order-during-change-01");
await show("2. changed", [before, during]);

const target = await repo.previewRollback(first.activation);
await repo.rollback({
  toActivation: first.activation,
  expectedActivation: target.expectedActivation,
  approvedChecksum: target.checksum,
  idempotencyKey: "demo-rollback-000000001",
  actorId,
});
const after = await order("demo-order-after-rollback-1");
await show("3. rolled back", [before, during, after]);

try {
  await repo.createDraft({
    scope: "global",
    scopeId: "*",
    key: "spend.policy",
    value: { paidAiEnabled: true },
    actorId,
  });
} catch (error) {
  console.log("4. unsafe setting rejected:", (error as Error).message);
}
