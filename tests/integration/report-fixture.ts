/** From a made-up order to a saved report and its delivery, in one memory store. No network. */
import { createLogger, createSeededIdSource, type DefinitionPins } from "@arthaveda/core";
import { createSimulatedSender, rebuildResult, type SimulatedSender } from "@arthaveda/astrology";
import {
  buildSyntheticBirthOrderInput,
  openReport,
  releaseHeldCalculation,
  reportRowId,
  scopedStore,
  type ContentPin,
  type MadeUpBirth,
} from "@arthaveda/database";
import { handleDeliveryRequest } from "../../functions/delivery-engine/src/handler.ts";
import { handleReportRequest } from "../../functions/report-engine/src/handler.ts";
import { contentFor, interpretOrder } from "../../functions/report-engine/src/interpretation.ts";
import reference from "../fixtures/reference-births.json" with { type: "json" };
import { BIRTH, TOWN, astrologyFixture, type FixtureOptions } from "./astrology-fixture.ts";
import { OWNER, contentOf } from "./content-store-fixture.ts";
import { filesOf, quickPdf } from "./pdf-fixture.ts";
import { PUBLISHED } from "./published-fixture.ts";

export const madeUp = (b: (typeof reference.births)[number]): MadeUpBirth => ({
  birthDate: b.date,
  birthTime: b.time,
  clock: "first",
  place: { offsetStatus: "confirmed", offsetSeconds: b.offsetSeconds },
  town: { ...TOWN, latitude: b.latitude, longitude: b.longitude },
});

/** Its report may go out without a person. That of `BIRTH` has too much near a border. */
export const CLEAR_BIRTH: MadeUpBirth = { ...BIRTH, birthTime: "10:47" };

export async function reportWorld(options: Omit<FixtureOptions, "start"> = {}) {
  const f = astrologyFixture({ ...options, start: PUBLISHED.start });
  const content = { ...contentOf(f.store), first: PUBLISHED.first, pin: PUBLISHED.pin };
  const { definitions } = PUBLISHED;
  const logs: string[] = [];
  const files = filesOf(f.store, () => f.clock.nowIso());
  const maker = quickPdf();
  let count = 0;
  const order = async (
    birth: MadeUpBirth = BIRTH,
    more: {
      content?: ContentPin | null;
      definitions?: DefinitionPins | null;
      languageCode?: string;
    } = {},
  ) => {
    count += 1;
    const pin = more.content === null ? undefined : (more.content ?? content.pin);
    const pins = more.definitions === null ? undefined : (more.definitions ?? definitions.pins);
    const key = `syn-interpret-${String(count).padStart(6, "0")}`;
    return f.orders.createWithJob(
      buildSyntheticBirthOrderInput(f.keys, key, birth, {
        ...(pin ? { content: pin } : {}),
        ...(pins ? { definitions: pins } : {}),
        ...(more.languageCode ? { languageCode: more.languageCode } : {}),
      }),
    );
  };
  const body = JSON.stringify({ version: 1, action: "drain", limit: 5 });
  const run = async (
    sender: SimulatedSender = createSimulatedSender(),
    more: Partial<Parameters<typeof handleReportRequest>[1]> = {},
  ) => {
    count += 1;
    const response = await handleReportRequest(
      { method: "POST", body },
      {
        store: f.store,
        clock: f.clock,
        idSource: createSeededIdSource(`run-${count}`),
        logger: createLogger((line) => logs.push(line)),
        calculation: { sender, keys: f.keys, timeoutMs: 40, sleep: async () => undefined },
        pdf: { maker, files },
        ...more,
      },
    );
    return response.body.counts;
  };
  const deliver = async (more: Partial<Parameters<typeof handleDeliveryRequest>[1]> = {}) => {
    count += 1;
    const response = await handleDeliveryRequest(
      { method: "POST", body },
      {
        store: f.store,
        clock: f.clock,
        keys: f.keys,
        files,
        idSource: createSeededIdSource(`delivery-${count}`),
        logger: createLogger((line) => logs.push(line)),
        ...more,
      },
    );
    return response.body.counts;
  };
  const withdraw = async (key: string) => {
    const items = (await content.owner.listItems()).filter((item) => item.key === key);
    for (const { id, rev } of items) {
      await content.owner.withdraw({ id, expectedRev: rev, reason: "wrong", actorId: OWNER });
    }
  };
  /** Makes the chapters of an order once more, only from what is saved. */
  const read = async (jobId: string) => {
    const job = await f.job(jobId);
    const ready = await contentFor(f.store, job);
    if (ready.status !== "ready") throw new Error(JSON.stringify(ready));
    const deps = { store: f.store, keys: f.keys, clock: f.clock };
    const rebuilt = await rebuildResult(deps, ready.order);
    if (rebuilt.status !== "done") throw new Error(rebuilt.code);
    const { result } = rebuilt;
    const out = interpretOrder(ready, result, f.keys.lookupKey, f.clock.nowMs());
    return { ready, content: ready.content, result, out };
  };
  const release = (jobId: string, discardAnswers = false) =>
    releaseHeldCalculation(
      { store: scopedStore(f.store, "calculation_review"), clock: f.clock },
      { jobId, actorId: "owner-1", reason: "checked", requestId: "cli_test", discardAnswers },
    );
  const reportRow = async (orderId: string, revision = 1) =>
    (await f.store.get("reports", reportRowId(orderId, revision)))!;
  const saved = async (orderId: string, revision = 1) =>
    openReport(f.keys, await reportRow(orderId, revision));
  const orderNow = async (orderId: string) => (await f.orders.getById(orderId))!;
  return {
    ...{ ...f, ...content, definitions, logs, files, maker, order, run, deliver, withdraw },
    ...{ read, release, reportRow, saved, orderNow },
  };
}
export type ReportWorld = Awaited<ReturnType<typeof reportWorld>>;
