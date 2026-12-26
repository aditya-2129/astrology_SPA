/**
 * Hosted configuration checks H3-05 to H3-07. Writes synthetic rows only and
 * never deletes. Each check puts back the active release and an ordering flag it
 * turned off, also when it fails. A flag last written by anyone else is left as
 * it is. After a release could not be put back, nothing turns ordering on, so
 * H3-07 is not run. If putting back fails or the process dies, run
 * restore-config with the reported baseline activation.
 */
import { canonicalJson, defaultIdSource, isAppError, type IdSource } from "@arthaveda/core";
import {
  SYNTHETIC_PRODUCT_ID,
  createConfigurationReader,
  createConfigurationRepository,
  createConfiguredOrders,
  createOrdersRepository,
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
  if (head?.releaseNumber === target?.releaseNumber) {
    // The active record must also lead to that release, or nothing can read it.
    await createConfigurationReader({ store: rows }).current();
    return false;
  }
  // With a damaged release nobody sees the website anyway, so an older one without pages is no
  // loss. While the active one can be read, going back to an empty website stays refused.
  const acceptNoPages = await createConfigurationReader({ store: rows })
    .current()
    .then(
      () => false,
      (error: unknown) => {
        // A lost connection says nothing about the release.
        if (!isAppError(error) || error.code !== "invalid") throw error;
        return true;
      },
    );
  await repo.rollback({
    toActivation,
    acceptNoPages,
    expectedActivation: back.expectedActivation,
    approvedChecksum: back.checksum,
    idempotencyKey,
    actorId: ACTOR,
  });
  return true;
}

type OrderingOutcome =
  | "turned_on"
  | "already_on"
  | "left_off_changed_by_other"
  | "left_off_no_flag_row"
  | "left_off_release_not_restored"
  | "not_restored_changed_during_recovery"
  | "not_restored_error";

/**
 * Turns ordering back on only if these checks were the last to write the flag.
 * A change made after the read wins and is not retried over. Never throws.
 */
async function restoreOrdering(rows: RowStore): Promise<OrderingOutcome> {
  try {
    const flag = await rows.get("feature_flags", orderingRowId());
    if (!flag) return "left_off_no_flag_row";
    if (flag.isEnabled === true) return "already_on";
    if (flag.updatedBy !== ACTOR) return "left_off_changed_by_other";
    await createConfigurationRepository({ store: rows }).setFlag(
      { ...ORDERING, isEnabled: true },
      { expectedRev: Number(flag.rev), actorId: ACTOR },
    );
    return "turned_on";
  } catch (error) {
    return isAppError(error) && error.code === "stale"
      ? "not_restored_changed_during_recovery"
      : "not_restored_error";
  }
}

/**
 * For a release that could not be restored: ordering must not be turned on,
 * whoever turned it off. Reads the flag for the report and never writes it, so
 * `updatedBy` still allows a later successful recovery to turn it on.
 */
async function orderingLeftAsIs(rows: RowStore): Promise<OrderingOutcome> {
  try {
    const flag = await rows.get("feature_flags", orderingRowId());
    if (!flag) return "left_off_no_flag_row";
    return flag.isEnabled === true ? "already_on" : "left_off_release_not_restored";
  } catch {
    return "not_restored_error";
  }
}

/**
 * The operator's way back after an interrupted or failed check. Reports both
 * halves, because either can fail on its own. Error text is never returned.
 */
export async function restoreConfiguration(rows: RowStore, toActivation: number) {
  const tag = defaultIdSource.randomHex(8);
  let release: "rolled_back" | "unchanged" | "failed";
  let releaseError: string | undefined;
  try {
    const rolledBack = await restoreRelease(rows, toActivation, `restore-config-${tag}`);
    release = rolledBack ? "rolled_back" : "unchanged";
  } catch (error) {
    release = "failed";
    releaseError = isAppError(error) ? error.code : "unexpected";
  }
  const ordering =
    release === "failed" ? await orderingLeftAsIs(rows) : await restoreOrdering(rows);
  return {
    ok: release !== "failed" && !ordering.startsWith("not_restored"),
    release,
    ...(releaseError ? { releaseError } : {}),
    ordering,
    rolledBack: release === "rolled_back",
    orderingEnabled: ordering === "turned_on",
  };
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
  let requests = 0;
  const key = () => `chk-config-${tag}-${(requests += 1)}`;
  const order = () => ({
    idempotencyKey: key(),
    productId: SYNTHETIC_PRODUCT_ID,
    languageCode: "en",
  });
  /**
   * An order with its settings only. It names no report, so it never needs published texts, and
   * the engine would leave it to a person.
   */
  async function placeOrder() {
    const input = order();
    const { version, values, pins } = await reader().forNewOrder(input);
    return createOrdersRepository({ store: rows, clock: CHECK_CLOCK }).createWithJob({
      ...input,
      productVersionId: version.id,
      priceMinor: version.priceMinor,
      currency: version.currency,
      snapshot: {
        productId: input.productId,
        productVersionId: version.id,
        configuration: pins,
      },
      jobKind: "synthetic_report",
      maxAttempts: (values["retry.jobs"] as { maxAttempts: number }).maxAttempts,
      isSynthetic: true,
    });
  }
  const settingsOf = async (orderId: string) => {
    const orders = createConfiguredOrders({ store: rows, clock: CHECK_CLOCK });
    return canonicalJson(await orders.settingsFor(orderId));
  };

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

  // Never cleared: a later check restoring its own baseline does not undo this.
  let releaseNotRestored = false;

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
        releaseNotRestored = true;
        throw new CheckFailure(`restore_failed:release:activation_${before.activation}`);
      }
    }
  }

  async function changeAndRollBack(): Promise<void> {
    const earlier = await placeOrder();
    const frozen = await settingsOf(earlier.order.$id);
    const values = JSON.parse(frozen) as { "retry.jobs": { maxAttempts: number } };
    const attempts = values["retry.jobs"].maxAttempts === 2 ? 3 : 2;

    await restoring(async (baseline) => {
      const retry = { baseBackoffSeconds: 60, maxBackoffSeconds: 600 };
      const first = await reviewed("retry.jobs", { ...retry, maxAttempts: attempts });
      // The full stop stops a run of digits in the tag being read as a phone number.
      const notice = `Synthetic check ${tag.slice(0, 8)}.${tag.slice(8)}`;
      const second = await reviewed("site.notice", notice);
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
    const earlier = await placeOrder();
    const frozen = await settingsOf(earlier.order.$id);
    const flag = await rows.get("feature_flags", orderingRowId());
    expect(flag?.isEnabled === true, "ordering_not_enabled_at_start");
    let disabled = false;
    try {
      await repo.setFlag(
        { ...ORDERING, isEnabled: false },
        { expectedRev: Number(flag.rev), actorId: ACTOR },
      );
      disabled = true;
      let refused = false;
      try {
        await placeOrder();
      } catch (error) {
        if (!isAppError(error) || error.detailCode !== "config_refused") throw error;
        refused = true;
      }
      expect(refused, "order_accepted_while_disabled");
      expect((await settingsOf(earlier.order.$id)) === frozen, "earlier_order_changed");
    } finally {
      // Also after a disable whose outcome was never confirmed.
      const outcome = await restoreOrdering(rows);
      // Already on after a confirmed disable means someone else turned it on.
      const restored = outcome === "turned_on" || (outcome === "already_on" && !disabled);
      if (!restored) throw new CheckFailure(`restore_failed:ordering_flag:${outcome}`);
    }
    await placeOrder();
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
    await runCheck("H3-07", async () => {
      // Its cleanup turns ordering on, so it must not touch the flag at all.
      expect(!releaseNotRestored, "not_run:release_not_restored");
      await disableOrdering();
    }),
  ];
}
