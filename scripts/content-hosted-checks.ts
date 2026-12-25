/**
 * The parts of content-hosted.ts, kept apart so tests can run them. Not product code.
 *
 * Content goes through the real repository under made-up names that no order of the product uses.
 * Made-up orders then go through the real report engine with simulated answers. Results hold codes
 * and counts only.
 */
import { randomBytes } from "node:crypto";
import { isAppError } from "@arthaveda/core";
import { createSimulatedSender } from "@arthaveda/astrology";
import {
  activeContentPin,
  loadContentRelease,
  readWithdrawnContent,
  scopedStore,
  type ContentImport,
} from "@arthaveda/database";
import {
  BIRTH,
  LEASE,
  askedTwice,
  checksOn,
  type CalculationCheckInput,
  type SyntheticExtras,
  type World,
} from "./astrology-hosted-checks.ts";
import { ACTOR, contentIn, definitionsIn, publishForChecks } from "./report-hosted-shared.ts";
import { expect, observed, outcomeOf } from "./checkout-hosted-checks.ts";

/** Reading them without a key must fail: the first two are new, the third holds the releases. */
export const CONTENT_TABLES = ["interpretation_rules", "knowledge_library"] as const;
export const CLOSED_TABLES = [...CONTENT_TABLES, "settings"] as const;
/** Everything the plan may create. Anything else in it stops the run. */
export const isContentTable = (resourceKey: string) =>
  /^(table|column|index):(interpretation_rules|knowledge_library)(\.|$)/.test(resourceKey);

const RULE = "dhan.second_in_eleventh";
const NEEDED = "frame.made_by";
/** At this minute the rising sign changes within the margin of an exact time. */
const ON_BORDER = "15:00";

const codeOf = (action: Promise<unknown>): Promise<string> =>
  action.then(
    () => "done",
    (error: unknown) => {
      if (isAppError(error)) return error.code;
      throw error;
    },
  );

export async function runContentChecks(
  input: CalculationCheckInput & { readonly content: readonly ContentImport[] },
) {
  const { shared, prefix, pin, extras } = await publishForChecks(input, input.content);

  const { check, measured, runAll } = checksOn({ ...input, isShared: shared.isMine, extras });
  measured.sharedReads = shared.use.reads;
  measured.sharedWrites = shared.use.writes;

  /** One rule and the texts that every report needs: enough for a release, and few rows. */
  const few = input.content.filter(
    (item) => item.key === RULE || /^(frame|title|words)\./.test(item.key),
  );
  const smallSet = async (w: World, name: string) => {
    const content = contentIn(w.store, `${prefix}-${name}`);
    await content.importer.importItems(few);
    return content;
  };
  const run = async (w: World, birth = BIRTH, more: SyntheticExtras = {}) => {
    const { order, jobId } = await w.order(birth, more);
    const sender = createSimulatedSender();
    const counts = await w.run(sender);
    return { order, jobId, sender, counts };
  };
  const heldUnpaid = async (
    w: World,
    { jobId, sender }: { jobId: string; sender: ReturnType<typeof createSimulatedSender> },
    code: string,
  ) => {
    const job = await w.jobs.getById(jobId);
    const is = `${job?.status}:${job?.lastErrorCode}`;
    expect(is === `review_hold:${code}`, `job:${is}`);
    expect(sender.requests.length === 0, `paid:${sender.requests.length}`);
  };

  return runAll([
    () =>
      check("K1", "The whole set, read back: every word, both languages", async (w) => {
        const release = await loadContentRelease(scopedStore(w.store, "content_reader"), pin);
        expect(release.mark === "test", "mark");
        const total = release.rules.length + release.texts.length;
        expect(total === input.content.length, `total:${total}`);
        const again = await contentIn(w.store, `${prefix}-all`).importer.importItems(input.content);
        expect(again.added.length === 0, `added:${again.added.length}`);
        for (const table of CLOSED_TABLES) {
          const id = shared.idsOf(table)[0]!;
          const read = await outcomeOf(() => input.outsider.getRow(table, id));
          expect(read === "refused" || read === "hidden", `read:${table}:${read}`);
          const list = await outcomeOf(() => input.outsider.listRows(table));
          expect(list === "refused", `list:${table}:${list}`);
        }
      }),
    () =>
      check("K2", "Publish, replace, go back, withdraw", async (w) => {
        const { owner, reader, approveAll, approval, withdraw } = await smallSet(w, "steps");
        expect((await codeOf(owner.preview())) === "invalid", "unapproved_was_usable");
        await approveAll();
        const first = await approval();
        const wrong = { ...first, approvedChecksum: "0".repeat(64) };
        expect((await codeOf(owner.publish(wrong))) === "stale", "other_words_published");
        await owner.publish(first);
        const replay = await owner.publish(first);
        expect(replay.activation === 1, `replay:${replay.activation}`);
        await owner.publish(await approval());
        const back = await owner.previewRollback(1);
        const request = {
          toRelease: 1,
          approvedChecksum: back.checksum,
          expectedActivation: back.expectedActivation,
          idempotencyKey: `hosted-back-${randomBytes(8).toString("hex")}`,
          actorId: ACTOR,
        };
        const third = await owner.rollback(request);
        expect(third.activation === 3 && third.releaseNumber === 1, "not_back");
        await withdraw(RULE);
        expect((await codeOf(owner.previewRollback(1))) === "invalid_transition", "came_back");
        const gone = await readWithdrawnContent(reader, `${prefix}-steps`);
        expect(gone.size === 3, `withdrawn:${gone.size}`);
      }),
    () =>
      check("K3", "Two people publish at the same moment: one wins", async (w) => {
        const { owner, approveAll, approval } = await smallSet(w, "race");
        await approveAll();
        for (let round = 1; round <= 3; round += 1) {
          const [one, two] = [await approval(), await approval()];
          const codes = await Promise.all([owner.publish(one), owner.publish(two)].map(codeOf));
          expect(codes.sort().join() === "done,stale", `round_${round}:${codes.join("+")}`);
        }
        const same = await approval();
        const both = await Promise.all([owner.publish(same), owner.publish(same)]);
        expect(both[0].activation === 4 && both[1].activation === 4, "published_twice");
      }),
    () =>
      check("K4", "A changed release is noticed before anything is paid", async (w) => {
        const { owner, reader, approveAll, approval } = await smallSet(w, "changed");
        await approveAll();
        await owner.publish(await approval());
        const mine = (await activeContentPin(reader, `${prefix}-changed`))!;
        const definitions = await definitionsIn(w.store, `${prefix}-changed`);
        const rows = await w.rowsOf("settings");
        const part = rows.find((row) => row.settingKey === "content.release")!;
        await input.rows.commit([
          {
            kind: "update",
            table: "settings",
            rowId: part.$id,
            // Not at the end, where a part may already have the character that is put there.
            data: { valueJson: String(part.valueJson).replace(/[a-z]/, "#") },
          },
        ]);
        await heldUnpaid(w, await run(w, BIRTH, { content: mine, definitions }), "content_changed");
      }),
    () =>
      check("K5", "An exact time: statements from the release, nothing readable", async (w) => {
        const { jobId, counts, sender } = await run(w);
        expect(counts.succeeded === 1, "not_done");
        expect(!askedTwice(sender), "asked_twice");
        const job = await w.jobs.getById(jobId);
        const { interpretation } = JSON.parse(job!.checkpointJson!) as {
          interpretation?: { statements?: number };
        };
        expect(interpretation, "no_statements");
        const text = JSON.stringify([await w.rowsOf("jobs"), await w.rowsOf("orders"), w.logs]);
        for (const [n, value] of ["1990-05", "19:55", "dhan.", "care.", "period."].entries()) {
          expect(!text.includes(value), `readable:${n}`);
        }
      }),
    () =>
      check("K6", "A rough time still gives a report", async (w) => {
        const rough = { ...BIRTH, precision: "approximate" as const, marginMinutes: 5 as const };
        const { counts, sender } = await run(w, rough);
        expect(counts.succeeded === 1, "not_done");
        expect(!sender.requests.includes("shadbala"), "asked_too_much");
      }),
    () =>
      check("K7", "A rising sign on a border waits, and nothing is paid", async (w) => {
        const border = { ...BIRTH, birthTime: ON_BORDER };
        await heldUnpaid(w, await run(w, border), "rising_sign_on_border");
      }),
    () =>
      check("K8", "A release that does not exist, and a missing language", async (w) => {
        const none = { ...pin, release: 9 };
        await heldUnpaid(w, await run(w, BIRTH, { content: none }), "content_missing");
        const { jobId } = await w.order(BIRTH, { languageCode: "mr" });
        const sender = createSimulatedSender();
        await w.run(sender);
        await heldUnpaid(w, { jobId, sender }, "language_missing");
      }),
    () =>
      check("K9", "A withdrawn text that every report needs stops a waiting order", async (w) => {
        const { owner, reader, approveAll, approval, withdraw } = await smallSet(w, "withdrawn");
        await approveAll();
        await owner.publish(await approval());
        const mine = (await activeContentPin(reader, `${prefix}-withdrawn`))!;
        const definitions = await definitionsIn(w.store, `${prefix}-withdrawn`);
        await withdraw(NEEDED);
        await heldUnpaid(
          w,
          await run(w, BIRTH, { content: mine, definitions }),
          "content_withdrawn",
        );
      }),
    () =>
      check("K10", "Two workers at the same moment: one report, every call once", async (w) => {
        await w.order();
        const sender = createSimulatedSender();
        const both = await Promise.all([w.run(sender), w.run(sender)]);
        let done = both[0].succeeded + both[1].succeeded;
        for (let round = 0; round < 3 && done === 0; round += 1) {
          w.clock.advanceSeconds(LEASE + 1);
          done += (await w.run(sender)).succeeded;
        }
        expect(!askedTwice(sender) && done === 1, `done:${done}`);
      }),
  ]);
}

/**
 * The second set at its full size: import, approve by a made-up person, publish twice, read back,
 * go back. No orders and no jobs. All rows carry a made-up set name.
 */
export async function runFullSizeChecks(
  input: Pick<CalculationCheckInput, "rows" | "outsider" | "onRow"> & {
    readonly content: readonly ContentImport[];
  },
) {
  const { store, use, idsOf } = observed(input.rows, input.onRow);
  const set = `test-${randomBytes(4).toString("hex")}-second`;
  const { importer, owner, reader, approveAll, approval } = contentIn(store, set);
  const results: { id: string; what: string; ok: boolean; reason?: string }[] = [];
  const step = async (id: string, what: string, run: () => Promise<void>) => {
    // Each step needs the one before.
    if (results.some((r) => !r.ok)) return;
    try {
      await run();
      results.push({ id, what, ok: true });
    } catch (error) {
      const reason = isAppError(error) ? error.code : error instanceof Error ? error.name : "?";
      results.push({ id, what, ok: false, reason });
    }
  };
  const mustBe = (isTrue: boolean, reason: string) => {
    if (!isTrue) throw Object.assign(new Error(reason), { name: reason });
  };
  const readBack = async (release: number) => {
    const pin = (await activeContentPin(reader, set))!;
    mustBe(pin.release === release, `release_${pin.release}`);
    const content = await loadContentRelease(reader, pin);
    const total = content.rules.length + content.texts.length;
    mustBe(content.mark === "test" && total === input.content.length, `total_${total}`);
  };
  await step("L1", "Import everything, then again without a change", async () => {
    const { added } = await importer.importItems(input.content);
    mustBe(added.length === input.content.length, `added_${added.length}`);
    const again = await importer.importItems(input.content);
    mustBe(again.added.length === 0, `added_again_${again.added.length}`);
  });
  await step("L2", "Approve by a made-up person and publish", async () => {
    mustBe((await codeOf(owner.preview())) === "invalid", "unapproved_was_usable");
    await approveAll();
    await owner.publish(await approval());
  });
  await step("L3", "Read the release back: every word, both languages", () => readBack(1));
  await step("L4", "Strangers cannot read or list it", async () => {
    for (const table of CLOSED_TABLES) {
      const read = await outcomeOf(() => input.outsider.getRow(table, idsOf(table)[0]!));
      mustBe(read === "refused" || read === "hidden", `read_${table}_${read}`);
      const list = await outcomeOf(() => input.outsider.listRows(table));
      mustBe(list === "refused", `list_${table}_${list}`);
    }
  });
  await step("L5", "Publish a second release and go back to the first", async () => {
    await owner.publish(await approval());
    await readBack(2);
    const back = await owner.previewRollback(1);
    await owner.rollback({
      toRelease: 1,
      approvedChecksum: back.checksum,
      expectedActivation: back.expectedActivation,
      idempotencyKey: `hosted-back-${randomBytes(8).toString("hex")}`,
      actorId: ACTOR,
    });
    await readBack(1);
  });
  return { results, measured: { ...use } };
}
