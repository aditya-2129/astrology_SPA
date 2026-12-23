/**
 * Publishes the seeded revisions that are waiting for review approval. The
 * operator previews first and approves that exact checksum and activation.
 * Revisions drafted by anyone else are never picked up here.
 */
import { AppError } from "@arthaveda/core";
import { createConfigurationRepository, type RowStore } from "@arthaveda/database";
import { DEFAULT_CONFIG_SEED, SEED_ACTOR, loadConfigurationSeed } from "./seed-config.ts";

export async function pendingSeedRevisions(
  store: RowStore,
  seed = loadConfigurationSeed(DEFAULT_CONFIG_SEED),
) {
  const repo = createConfigurationRepository({ store });
  const pending: string[] = [];
  /** Seed keys that seed-config has not finished: no revision, or still a draft. */
  const incomplete: string[] = [];
  for (const { key } of seed.settings) {
    const [latest] = await store.list("settings", {
      filters: [
        { field: "scope", op: "eq", value: "global" },
        { field: "scopeId", op: "eq", value: "*" },
        { field: "settingKey", op: "eq", value: key },
      ],
      orderBy: { field: "version", direction: "desc" },
      limit: 1,
    });
    if (!latest) incomplete.push(key);
    if (latest?.updatedBy !== SEED_ACTOR) continue;
    const revision = await repo.getRevision(latest.$id);
    if (revision.status === "in_review") pending.push(revision.id);
    if (revision.status === "draft") incomplete.push(key);
  }
  return { include: pending.sort(), incomplete };
}

export async function previewSeedPublication(store: RowStore) {
  const { include, incomplete } = await pendingSeedRevisions(store);
  if (include.length === 0 || incomplete.length > 0) {
    return { include, incomplete, expectedActivation: null, checksum: null };
  }
  const { expectedActivation, checksum } = await createConfigurationRepository({ store }).preview({
    include,
  });
  return { include, incomplete, expectedActivation, checksum };
}

export async function publishSeed(
  store: RowStore,
  approval: { readonly checksum?: string; readonly expectedActivation?: number },
) {
  const { include, incomplete } = await pendingSeedRevisions(store);
  if (incomplete.length > 0) {
    throw new AppError(
      "invalid",
      `Seed is incomplete, run seed-config first: ${incomplete.join(", ")}`,
    );
  }
  // A repeat after success finds nothing left to publish and writes nothing.
  if (include.length === 0) return { published: false as const, include };
  const { checksum, expectedActivation } = approval;
  if (!checksum || expectedActivation === undefined || !Number.isSafeInteger(expectedActivation)) {
    throw new AppError(
      "invalid",
      "publish-config needs --checksum and --expected-activation from preview-config",
    );
  }
  const result = await createConfigurationRepository({ store }).publish({
    include,
    expectedActivation,
    approvedChecksum: checksum,
    idempotencyKey: `seed-publish-${expectedActivation}-${checksum}`,
    actorId: SEED_ACTOR,
  });
  return { published: true as const, include, ...result };
}
