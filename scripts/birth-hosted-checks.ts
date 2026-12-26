/**
 * The parts of birth-hosted.ts, kept apart so tests can run them. Not product code.
 *
 * Made-up orders with encrypted birth details go through the real report engine with simulated
 * answers, as in astrology-hosted-checks.ts. Results hold codes and counts only.
 */
import { randomBytes } from "node:crypto";
import { createFieldCipher, isAppError, latestEndDate } from "@arthaveda/core";
import { createSimulatedSender } from "@arthaveda/astrology";
import {
  correctBirthDetails,
  runRetention,
  scopedStore,
  type BirthChange,
  type ContentImport,
  type MadeUpBirth,
  type Row,
} from "@arthaveda/database";
import {
  BIRTH,
  DAY,
  LEASE,
  askedTwice,
  checksOn,
  type CalculationCheckInput,
  type World,
} from "./astrology-hosted-checks.ts";
import { expect, outcomeOf } from "./checkout-hosted-checks.ts";
import { publishForChecks } from "./report-hosted-shared.ts";

/** What nobody without a key may read. */
export const PRIVATE_TABLES = ["birth_profiles", "customers", "calculation_cache"] as const;
const FULL = 8;
/** The clocks went back that night and the customer did not know which hour it was. */
const UNSURE: MadeUpBirth = {
  birthDate: "1987-10-25",
  birthTime: "01:30",
  clock: "unknown",
  town: { ...BIRTH.town, latitude: 40.71, longitude: -74.01, zone: "America/New_York" },
};

export async function runBirthChecks(
  input: CalculationCheckInput & { readonly content: readonly ContentImport[] },
) {
  const { shared, extras } = await publishForChecks(input, input.content);
  const { tag, check, runAll } = checksOn({ ...input, isShared: shared.isMine, extras });
  const correct = (w: World, orderId: string, change: BirthChange) =>
    correctBirthDetails(
      { store: scopedStore(w.store, "birth_correction"), keys: w.keys, clock: w.clock },
      { orderId, actorId: "hosted-check", reason: "hosted_check", requestId: `cli_${tag}`, change },
    );
  const heldAs = async (w: World, jobId: string, code: string) => {
    const job = await w.jobs.getById(jobId);
    const is = `${job?.status}:${job?.lastErrorCode}`;
    expect(is === `review_hold:${code}`, `job:${is}`);
  };
  const isEmpty = (row: Row) =>
    [row.subjectSealed, row.placeSealed, row.inputHash].every((v) => (v ?? null) === null);
  /** Nothing of it may stand anywhere outside the encryption. */
  const nothingReadable = async (w: World, values: readonly string[]) => {
    const tables = ["birth_profiles", "customers", "calculation_cache", "provider_usage"] as const;
    const rows = await Promise.all([...tables, "jobs" as const, "orders" as const].map(w.rowsOf));
    const text = JSON.stringify([rows, w.logs]);
    for (const [n, value] of values.entries()) expect(!text.includes(value), `readable:${n}`);
  };

  return runAll([
    () =>
      check("H1", "An exact time: the engine opens the sealed details itself", async (w) => {
        await w.order();
        const sender = createSimulatedSender();
        expect((await w.run(sender)).succeeded === 1, "not_done");
        expect(sender.requests.length >= FULL && !askedTwice(sender), "calls");
        await nothingReadable(w, ["1990-05", "19:55", "19.07", "72.88", "Mumbai", "Kolkata"]);
        for (const table of PRIVATE_TABLES) {
          const [row] = await w.rowsOf(table);
          expect(row, `no_row:${table}`);
          const read = await outcomeOf(() => input.outsider.getRow(table, row.$id));
          expect(read === "refused" || read === "hidden", `read:${table}:${read}`);
          const list = await outcomeOf(() => input.outsider.listRows(table));
          expect(list === "refused", `list:${table}:${list}`);
        }
      }),
    () =>
      check("H2", "A rough time: the strengths are neither asked nor paid", async (w) => {
        await w.order({ ...BIRTH, precision: "approximate", marginMinutes: 5 });
        const sender = createSimulatedSender();
        expect((await w.run(sender)).succeeded === 1, "not_done");
        const strengths = sender.requests.filter((r) => r === "shadbala");
        expect(strengths.length === 0 && sender.requests.length <= FULL, "asked_too_much");
      }),
    () =>
      check("H3", "No time: nothing is asked until a person adds it", async (w) => {
        const { order, jobId } = await w.order({ ...BIRTH, birthTime: null });
        const sender = createSimulatedSender();
        expect((await w.run(sender)).held === 1, "not_held");
        await heldAs(w, jobId, "birth_time_needed");
        expect(sender.requests.length === 0, "asked_without_time");
        const { revision } = await correct(w, order.$id, {
          precision: "exact",
          birthTime: "05:41",
        });
        expect(revision === 2, `revision:${revision}`);
        expect((await w.run(sender)).succeeded === 1, "not_continued");
        const [old, now] = (await w.rowsOf("birth_profiles")).sort(
          (a, b) => Number(a.revision) - Number(b.revision),
        );
        expect(old && isEmpty(old) && now && !isEmpty(now), "old_not_empty");
        await nothingReadable(w, ["05:41"]);
      }),
    () =>
      check("H4", "An unsure clock waits until a person confirms the offset", async (w) => {
        const { order, jobId } = await w.order(UNSURE);
        const sender = createSimulatedSender();
        expect((await w.run(sender)).held === 1, "not_held");
        await heldAs(w, jobId, "offset_unsure");
        expect(sender.requests.length === 0, "asked_although_unsure");
        await correct(w, order.$id, { clock: "second", offsetSeconds: -18_000 });
        expect((await w.run(sender)).succeeded === 1, "not_continued");
      }),
    () =>
      check("H5", "A wrong key opens nothing and pays nothing", async (w) => {
        const { jobId } = await w.order();
        const cipher = createFieldCipher(new Map([[1, randomBytes(32)]]));
        const sender = createSimulatedSender();
        const counts = await w.run(sender, { keys: { ...w.keys, cipher } });
        expect(counts.held === 1 && sender.requests.length === 0, "not_held");
        await heldAs(w, jobId, "details_unreadable");
        await w.release(jobId);
        expect((await w.run(sender)).succeeded === 1, "not_continued");
      }),
    () =>
      check("H6", "Two workers at the same moment: every call once", async (w) => {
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
    () =>
      check("H7", "A correction empties the old answers and calculates anew", async (w) => {
        const { order } = await w.order();
        let busy = true;
        const first = createSimulatedSender({
          fault: (path) =>
            busy && path === "major_vdasha" ? { kind: "status", status: 429 } : undefined,
        });
        expect((await w.run(first)).retried === 1, "not_waiting");
        busy = false;
        const { birthProfileId } = await correct(w, order.$id, { birthTime: "05:41" });
        const old = await w.rowsOf("calculation_cache");
        const emptied = old.every(
          (a) => a.status === "invalid" && (a.resultSealed ?? null) === null,
        );
        expect(old.length > 5 && emptied, `emptied:${old.length}`);
        const second = createSimulatedSender();
        expect((await w.run(second)).succeeded === 1, "not_continued");
        expect(second.requests.length >= FULL, "old_answers_used");
        const valid = (await w.rowsOf("calculation_cache")).filter((a) => a.status === "fresh");
        expect(valid.length === second.requests.length, `valid:${valid.length}`);
        expect(
          valid.every((a) => a.birthProfileId === birthProfileId),
          "other_revision",
        );
      }),
    () =>
      check("H8", "A correction and a worker at the same moment: one wins", async (w) => {
        for (let round = 1; round <= 3; round += 1) {
          const { order } = await w.order();
          const sender = createSimulatedSender();
          const [corrected, counts] = await Promise.all([
            correct(w, order.$id, { birthTime: "05:41" }).then(
              ({ birthProfileId }) => birthProfileId,
              (error: unknown) => {
                expect(isAppError(error), "correction_error");
                expect(["stale", "invalid_transition"].includes(error.code), `code:${error.code}`);
                return null;
              },
            ),
            w.run(sender),
          ]);
          let done = counts.succeeded;
          for (let more = 0; more < 3 && done === 0; more += 1) {
            w.clock.advanceSeconds(LEASE + 1);
            done += (await w.run(sender)).succeeded;
          }
          expect(done === 1, `done_${done}:round_${round}`);
          const used = corrected ?? order.birthProfileId;
          const profile = await w.store.get("birth_profiles", used!);
          expect(profile && !isEmpty(profile), `emptied:round_${round}`);
          const answers = (await w.rowsOf("calculation_cache")).filter(
            (a) => a.scopeId === order.$id && a.status === "fresh",
          );
          expect(answers.length >= FULL, `answers:round_${round}`);
          expect(
            answers.every((a) => a.birthProfileId === used),
            `mixed:round_${round}`,
          );
          w.clock.advanceSeconds(DAY);
        }
      }),
    () =>
      check("H9", "The clean-up empties both revisions and all answers", async (w) => {
        const { order } = await w.order();
        await correct(w, order.$id, { birthTime: "05:41" });
        expect((await w.run(createSimulatedSender())).succeeded === 1, "not_done");
        const lastDate = Date.parse(latestEndDate(order.placedAt));
        w.clock.advanceSeconds(Math.ceil((lastDate - w.clock.nowMs()) / 1000) + 1);
        await runRetention(
          { store: scopedStore(w.store, "retention"), clock: w.clock, files: w.files },
          { apply: true, requestId: `cli_${tag}` },
        );
        const profiles = await w.rowsOf("birth_profiles");
        expect(profiles.length === 2 && profiles.every(isEmpty), "profiles_left");
        const answers = await w.rowsOf("calculation_cache");
        expect(
          answers.every((a) => (a.resultSealed ?? null) === null),
          "answers_left",
        );
      }),
  ]);
}
