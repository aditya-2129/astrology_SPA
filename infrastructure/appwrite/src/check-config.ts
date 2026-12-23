/**
 * Hosted configuration checks H3-05 to H3-07. Writes synthetic rows only and
 * never deletes. Each check puts the active release and the ordering flag back,
 * also when it fails. If that itself fails or the process dies, run
 * restore-config with the reported baseline activation.
 */
import { canonicalJson, defaultIdSource, isAppError, type IdSource } from "@arthaveda/core";
import {
  SYNTHETIC_PRODUCT_ID,
  createConfigurationReader,
  createConfigurationRepository,
  createConfiguredOrders,
  flagRowId,
  type RowStore,
} from "@arthaveda/database";
import { CHECK_CLOCK, CheckFailure, expect, runCheck, type CheckResult } from "./check.ts";

const ACTOR = "hosted-check";
const ORDERING = { flagKey: "ordering.enabled", scope: "global", scopeId: "*" } as const;

const orderingRowId = () => flagRowId(ORDERING);

/**
 * Rolls back to the release an activation used. Only activation records are read
 * to decide, so a damaged newer release cannot block the way back.
 */
async function restoreRelease(rows: RowStore, toActivation: number, idempotencyKey: string) {
  const repo = createConfigurationRepository({ store: rows });
  const back = await repo.previewRollback(toActivation);
  const [head] = await repo.history({ limit: 1 });
  const [target] = await repo.history({ before: toActivation + 1, limit: 1 });
  // By release number: a later release with the same content may still be damaged.
  if (head?.releaseNumber === target?.releaseNumber) return false;
  await repo.rollback({
    toActivation,
    expectedActivation: back.expectedActivation,
    approvedChecksum: back.checksum,
    idempotencyKey,
    actorId: ACTOR,
  });
  return true;
}

/** Re-enables ordering from whatever revision the flag is at now. */
async function restoreOrdering(rows: RowStore) {
  const flag = await rows.get("feature_flags", orderingRowId());
  if (flag?.isEnabled === true) return false;
  await createConfigurationRepository({ store: rows }).setFlag(
    { ...ORDERING, isEnabled: true },
    { expectedRev: flag ? Number(flag.rev) : null, actorId: ACTOR },
  );
  return true;
}

/** The operator's way back after an interrupted or failed check. */
export async function restoreConfiguration(rows: RowStore, toActivation: number) {
  const tag = defaultIdSource.randomHex(8);
  let rolledBack = false;
  let orderingEnabled = false;
  try {
    rolledBack = await restoreRelease(rows, toActivation, `restore-config-${tag}`);
  } finally {
    // Attempted even when the release cannot be restored.
    orderingEnabled = await restoreOrdering(rows);
  }
  return { rolledBack, orderingEnabled };
}

export async function runConfigChecks(input: {
  readonly rows: RowStore;
  readonly idSource?: IdSource;
}): Promise<CheckResult[]> {
  const { rows } = input;
  const tag = (input.idSource ?? defaultIdSource).randomHex(8);
  // Real time for activation records. Only orders and jobs are placed far ahead.
  const repo = createConfigurationRepository({ store: rows });
  // A new reader each time, so nothing is answered from an earlier read's cache.
  const reader = () => createConfigurationReader({ store: rows });
  const orders = () => createConfiguredOrders({ store: rows, clock: CHECK_CLOCK });
  let requests = 0;
  const key = () => `chk-config-${tag}-${(requests += 1)}`;
  const order = () => ({
    idempotencyKey: key(),
    productId: SYNTHETIC_PRODUCT_ID,
    languageCode: "en",
  });
  const settingsOf = async (orderId: string) => canonicalJson(await orders().settingsFor(orderId));

  async function reviewed(settingKey: string, value: unknown) {
    const draft = await repo.createDraft({
      scope: "global",
      scopeId: "*",
      key: settingKey,
      value,
      actorId: ACTOR,
    });
    return repo.submitForReview({ id: draft.id, expectedRev: draft.rev, actorId: ACTOR });
  }

  async function approval(include: string[]) {
    const preview = await repo.preview({ include });
    return {
      include,
      expectedActivation: preview.expectedActivation,
      approvedChecksum: preview.checksum,
      idempotencyKey: key(),
      actorId: ACTOR,
    };
  }

  /** Runs with the active release noted, then returns to it whatever happened. */
  async function restoring(action: (baseline: number) => Promise<void>): Promise<void> {
    const before = await reader().current();
    try {
      await action(before.activation);
    } finally {
      try {
        await restoreRelease(rows, before.activation, key());
        expect((await reader().current()).checksum === before.checksum, "release_not_restored");
      } catch {
        throw new CheckFailure(`restore_failed:release:activation_${before.activation}`);
      }
    }
  }

  async function changeAndRollBack(): Promise<void> {
    const earlier = await orders().create(order());
    const frozen = await settingsOf(earlier.order.$id);
    const values = JSON.parse(frozen) as { "retry.jobs": { maxAttempts: number } };
    const attempts = values["retry.jobs"].maxAttempts === 2 ? 3 : 2;

    await restoring(async (baseline) => {
      const retry = { baseBackoffSeconds: 60, maxBackoffSeconds: 600 };
      const first = await reviewed("retry.jobs", { ...retry, maxAttempts: attempts });
      const second = await reviewed("site.notice", `Synthetic check ${tag}`);
      // Both approvals are made against the same activation.
      const competing = [await approval([first.id]), await approval([second.id])];
      const settled = await Promise.allSettled(competing.map((c) => repo.publish(c)));
      const lost = settled.filter((r) => r.status === "rejected");
      expect(lost.length === 1, `winners_${settled.length - lost.length}`);
      const reason: unknown = lost[0]!.reason;
      expect(isAppError(reason) && reason.code === "stale", "loser_not_stale");
      expect((await reader().current()).activation === baseline + 1, "activation_not_next");
      expect((await settingsOf(earlier.order.$id)) === frozen, "earlier_order_changed");
    });
    expect((await settingsOf(earlier.order.$id)) === frozen, "earlier_order_changed");
  }

  /** A release of more than one part, holding multi-byte text. */
  async function largeRelease(): Promise<void> {
    await restoring(async () => {
      const text = "\u0905".repeat(100);
      const rule = {
        field: "synthetic.field",
        operator: "in",
        value: Array.from({ length: 45 }, () => text),
      };
      const large = await reviewed("report.rules", [rule, rule, rule]);
      const request = await approval([large.id]);
      const result = await repo.publish(request);
      const [record] = await repo.history({ limit: 1 });
      expect(record!.parts > 1, "release_not_split");
      const loaded = await reader().current();
      expect(loaded.checksum === result.checksum, "release_read_back_differs");

      const all = await rows.list("settings", { limit: 4 });
      const head = await rows.list("settings", { limit: 2 });
      const tail = await rows.list("settings", { limit: 2, cursorAfter: head.at(-1)!.$id });
      expect(
        canonicalJson([...head, ...tail].map((r) => r.$id)) ===
          canonicalJson(all.map((r) => r.$id)),
        "paging_differs",
      );
    });
  }

  async function disableOrdering(): Promise<void> {
    const earlier = await orders().create(order());
    const frozen = await settingsOf(earlier.order.$id);
    const flag = await rows.get("feature_flags", orderingRowId());
    expect(flag?.isEnabled === true, "ordering_not_enabled_at_start");
    try {
      await repo.setFlag(
        { ...ORDERING, isEnabled: false },
        { expectedRev: Number(flag.rev), actorId: ACTOR },
      );
      let refused = false;
      try {
        await orders().create(order());
      } catch (error) {
        if (!isAppError(error) || error.detailCode !== "config_refused") throw error;
        refused = true;
      }
      expect(refused, "order_accepted_while_disabled");
      expect((await settingsOf(earlier.order.$id)) === frozen, "earlier_order_changed");
    } finally {
      // Also after a disable whose outcome was never confirmed.
      try {
        await restoreOrdering(rows);
      } catch {
        throw new CheckFailure("restore_failed:ordering_flag");
      }
    }
    await orders().create(order());
  }

  // Without a published release there is nothing to check or to return to.
  const ready = await runCheck("H3-ready", async () => {
    try {
      await reader().current();
    } catch (error) {
      if (isAppError(error) && error.code === "unavailable") {
        throw new CheckFailure("not_published");
      }
      throw error;
    }
  });
  if (ready.status !== "pass") return [ready];

  return [
    await runCheck("H3-05", changeAndRollBack),
    await runCheck("H3-06", largeRelease),
    await runCheck("H3-07", disableOrdering),
  ];
}
