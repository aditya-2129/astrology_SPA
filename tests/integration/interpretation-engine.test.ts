/** From an order to statements, inside the report engine: groups M, T and L. No network. */
import { beforeAll, describe, expect, it } from "vitest";
import { REPORT_CHAPTERS, createLogger, createSeededIdSource, textChecksum } from "@arthaveda/core";
import { createSimulatedSender, rebuildResult, type SimulatedSender } from "@arthaveda/astrology";
import { aroundSimulated } from "@arthaveda/astrology/testing";
import {
  buildSyntheticBirthOrderInput,
  createConfigurationRepository,
  releaseHeldCalculation,
  scopedStore,
  type ContentPin,
  type MadeUpBirth,
  type RowData,
} from "@arthaveda/database";
import { handleReportRequest } from "../../functions/report-engine/src/handler.ts";
import { contentFor, interpretOrder } from "../../functions/report-engine/src/interpretation.ts";
import reference from "../fixtures/reference-births.json" with { type: "json" };
import { BIRTH, TOWN, astrologyFixture } from "./astrology-fixture.ts";
import { OWNER, SET, publishedContent, refusedToday } from "./content-store-fixture.ts";

const COMBINATION = "dhan.second_in_eleventh";
const madeUp = (b: (typeof reference.births)[number]): MadeUpBirth => ({
  birthDate: b.date,
  birthTime: b.time,
  clock: "first",
  place: { offsetStatus: "confirmed", offsetSeconds: b.offsetSeconds },
  town: { ...TOWN, latitude: b.latitude, longitude: b.longitude },
});

async function world() {
  const f = astrologyFixture();
  const content = await publishedContent(f.store);
  const logs: string[] = [];
  let count = 0;
  const order = async (
    birth: MadeUpBirth = BIRTH,
    more: { content?: ContentPin | null; languageCode?: string } = {},
  ) => {
    count += 1;
    const pin = more.content === null ? undefined : (more.content ?? content.pin);
    return f.orders.createWithJob(
      buildSyntheticBirthOrderInput(
        f.keys,
        `syn-interpret-${String(count).padStart(6, "0")}`,
        birth,
        {
          ...(pin ? { content: pin } : {}),
          ...(more.languageCode ? { languageCode: more.languageCode } : {}),
        },
      ),
    );
  };
  const run = async (sender: SimulatedSender = createSimulatedSender()) => {
    count += 1;
    const response = await handleReportRequest(
      { method: "POST", body: JSON.stringify({ version: 1, action: "drain", limit: 5 }) },
      {
        store: f.store,
        clock: f.clock,
        idSource: createSeededIdSource(`run-${count}`),
        logger: createLogger((line) => logs.push(line)),
        calculation: { sender, keys: f.keys, timeoutMs: 40, sleep: async () => undefined },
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
  /** Looks at the finished order again, as Phase 11 will. */
  const read = async (jobId: string) => {
    const job = await f.job(jobId);
    const ready = await contentFor(f.store, job);
    if (ready.status !== "ready") throw new Error(JSON.stringify(ready));
    const rebuilt = await rebuildResult(
      { store: f.store, keys: f.keys, clock: f.clock },
      ready.order,
    );
    if (rebuilt.status !== "done") throw new Error(rebuilt.code);
    return {
      ...ready,
      result: rebuilt.result,
      out: interpretOrder(ready, rebuilt.result, f.keys.lookupKey),
    };
  };
  const release = (jobId: string, discardAnswers = false) =>
    releaseHeldCalculation(
      { store: scopedStore(f.store, "calculation_review"), clock: f.clock },
      { jobId, actorId: "owner-1", reason: "checked", requestId: "cli_test", discardAnswers },
    );
  return { ...f, ...content, logs, order, run, withdraw, read, release };
}

describe("statements for the twelve made-up births", () => {
  let w: Awaited<ReturnType<typeof world>>;
  beforeAll(async () => {
    w = await world();
  });

  it.each(reference.births.flatMap((b) => [[b.id, "en", b] as const, [b.id, "hi", b] as const]))(
    "%s in %s: each one leads back to a saved answer, a verse and approved words",
    async (_id, languageCode, birth) => {
      const { jobId } = await w.order(madeUp(birth), { languageCode });
      const counts = await w.run();
      const job = await w.job(jobId);
      if (counts.held === 1) {
        // The two honest ways to say no. Nothing else may stop a made-up birth.
        expect(["rising_sign_on_border", "too_little_to_say"]).toContain(job.lastErrorCode);
        return;
      }
      expect(counts.succeeded).toBe(1);
      const writes = w.store.writeCount;
      const { out, result, content } = await w.read(jobId);
      expect(w.store.writeCount).toBe(writes);
      if (out.status !== "done") throw new Error(out.code);
      // The same as the engine saw: only the digest was kept.
      expect(JSON.parse(job.checkpointJson!).interpretation).toEqual(out.summary);
      const statements = out.interpretation.chapters.flatMap((c) => c.statements);
      expect(statements.length).toBeGreaterThan(0);
      for (const statement of statements) {
        const rule = content.rules.find((r) => r.key === statement.rule.key)!;
        expect(statement.rule.checksum).toBe(rule.checksum);
        const text = content.texts.find(
          (t) => t.key === statement.text.key && t.language === languageCode,
        )!;
        expect(statement.text.checksum).toBe(
          textChecksum(text.key, text.language, text.version, text.definition),
        );
        expect(statement.sources.length).toBeGreaterThan(0);
        expect(statement.evidence.length).toBeGreaterThan(0);
        for (const { finding, value, source } of statement.evidence) {
          expect(result.findings[finding]!.value).toEqual(value);
          expect(source.mode).toBe("simulated");
          expect(w.rows("calculation_cache").some((r) => r.scopeId === job.orderId)).toBe(true);
        }
      }
    },
  );

  it("keeps the birth and the rules that were true out of logs, jobs and orders", () => {
    const text = [
      ...w.logs,
      ...(["jobs", "orders", "provider_usage"] as const).map((t) => JSON.stringify(w.rows(t))),
    ]
      .join("\n")
      .replace(/[0-9a-f]{16,}/g, "(id)");
    for (const { date, time } of reference.births) {
      expect(text).not.toContain(date);
      expect(text).not.toContain(`"${time}"`);
    }
    for (const word of ["dhan.", "care.", "period.", "latitude", "evidence", "Venus", "venus"]) {
      expect(text).not.toContain(word);
    }
  });
});

/** The exit check of Phase 10: nothing in a report comes from an AI provider. */
describe("a complete report with all AI switched off", () => {
  it.each(["en", "hi"])(
    "is made of approved texts only, and is the same again (%s)",
    async (languageCode) => {
      const w = await world();
      const config = createConfigurationRepository({ store: w.store, clock: w.clock });
      for (const providerKey of ["gemini", "groq"]) {
        await config.setProvider(
          {
            providerKey,
            kind: "ai",
            adapterKey: `mock-${providerKey}`,
            mode: "disabled",
            config: {},
            currency: "INR",
            spendCeilingMicros: 0,
          },
          { expectedRev: null },
        );
      }
      await config.setFlag(
        { flagKey: "ai.writing", scope: "global", scopeId: "*", isEnabled: false },
        { expectedRev: null, actorId: OWNER },
      );
      const { jobId } = await w.order(madeUp(reference.births.find((b) => b.id === "R9")!), {
        languageCode,
      });
      expect((await w.run()).succeeded).toBe(1);
      const { out, content } = await w.read(jobId);
      if (out.status !== "done") throw new Error(out.code);
      const { chapters } = out.interpretation;
      expect(chapters.map((c) => c.key)).toEqual([...REPORT_CHAPTERS]);
      // Blanks are filled with months of the made-up birth. Around them every letter is approved.
      const approved = content.texts.flatMap((t) =>
        t.language === languageCode && t.definition.kind !== "glossary" ? [t.definition.text] : [],
      );
      const isApproved = (text: string) =>
        approved.some((a) => {
          const parts = a.split(/\{\w+\}/u);
          let at = 0;
          return (
            text.startsWith(parts[0]!) &&
            text.endsWith(parts.at(-1)!) &&
            parts.every((part) => {
              const found = text.indexOf(part, at);
              at = found + part.length;
              return found >= 0;
            })
          );
        });
      const said = chapters.flatMap((c) => [
        c.title.text,
        ...c.notes.map((n) => n.text),
        ...c.practices.map((p) => p.text),
        ...c.statements.flatMap((s) => [s.text.text, ...(s.note ? [s.note.text] : [])]),
      ]);
      expect(said.length).toBeGreaterThan(15);
      for (const text of said) expect(isApproved(text), text).toBe(true);
      expect((await w.read(jobId)).out).toEqual(out);
      expect(JSON.stringify(w.rows("provider_usage"))).not.toMatch(/gemini|groq/i);
    },
  );
});

describe("after the answers are there", () => {
  it("waits for a person when a sentence is refused or cannot be finished", async () => {
    const w = await world();
    const { jobId } = await w.order();
    await w.run();
    const { status, order, pin, content, withdrawn, result } = await w.read(jobId);
    const saying = (text: string) => {
      const texts = content.texts.map((t) =>
        t.definition.kind === "glossary" ? t : { ...t, definition: { ...t.definition, text } },
      );
      const ready = { status, order, pin, content: { ...content, texts }, withdrawn } as const;
      return interpretOrder(ready, result, w.keys.lookupKey);
    };
    expect(saying("You will be rich.")).toEqual({ status: "hold", code: "blocked_statement" });
    expect(saying("Your {nothing}.")).toEqual({ status: "hold", code: "content_refused" });
  });
});

describe("before anything is paid", () => {
  const nothingPaid = async (
    w: Awaited<ReturnType<typeof world>>,
    order: Promise<{ jobId: string }>,
    code: string,
  ) => {
    const { jobId } = await order;
    const sender = createSimulatedSender();
    expect(await w.run(sender)).toMatchObject({ held: 1, succeeded: 0 });
    expect(await w.job(jobId)).toMatchObject({ status: "review_hold", lastErrorCode: code });
    expect(sender.requests).toEqual([]);
    expect(w.rows("provider_usage")).toEqual([]);
  };

  it("stops at a release that is missing, changed or not the one of the order", async () => {
    const w = await world();
    await nothingPaid(w, w.order(BIRTH, { content: { ...w.pin, release: 9 } }), "content_missing");
    const other = { ...w.pin, checksum: "0".repeat(64) };
    await nothingPaid(w, w.order(BIRTH, { content: other }), "content_changed");
    const part = w.rows("settings").find((r) => r.settingKey === "content.release")!;
    const data: RowData = { valueJson: `${String(part.valueJson).slice(0, -1)} ` };
    await w.store.commit([{ kind: "update", table: "settings", rowId: part.$id, data }]);
    await nothingPaid(w, w.order(), "content_changed");
  });

  it("waits for a person when today's checks refuse words of an older release", async () => {
    const w = await world();
    const pin = await refusedToday(w.store, w.pin, COMBINATION);
    await nothingPaid(w, w.order(BIRTH, { content: pin }), "content_refused");
  });

  it("stops at a language we have no texts for, and never takes another one", async () => {
    const w = await world();
    await nothingPaid(w, w.order(BIRTH, { languageCode: "mr" }), "language_missing");
  });

  it("stops when a sentence that every report needs was withdrawn", async () => {
    const w = await world();
    await w.withdraw("frame.made_by");
    await nothingPaid(w, w.order(), "content_withdrawn");
  });

  it("has nothing for an order that is not made up", async () => {
    const w = await world();
    const { order, jobId } = await w.order();
    await w.store.commit([
      { kind: "update", table: "orders", rowId: order.$id, data: { isSynthetic: false } },
    ]);
    expect(await contentFor(w.store, await w.job(jobId))).toEqual({
      status: "hold",
      code: "content_missing",
    });
  });

  it("lets a made-up order from before the first release through, and says so", async () => {
    const w = await world();
    const { jobId } = await w.order(BIRTH, { content: null });
    expect(await w.run()).toMatchObject({ succeeded: 1 });
    expect(JSON.parse((await w.job(jobId)).checkpointJson!)).not.toHaveProperty("interpretation");
    expect(w.logs.some((line) => line.includes("content_none"))).toBe(true);
  });
});

describe("something changes while an order is worked on", () => {
  /** Does something once, during the first call. */
  const during = (act: () => Promise<void>) => {
    let isDone = false;
    const inner = createSimulatedSender();
    const sender = aroundSimulated(inner, async (_request, next) => {
      if (!isDone) {
        isDone = true;
        await act();
      }
      return next();
    });
    return { sender, inner };
  };

  it("looks at withdrawn texts again just before they are used", async () => {
    const w = await world();
    const { jobId } = await w.order();
    const { sender, inner } = during(() => w.withdraw("frame.made_by"));
    expect(await w.run(sender)).toMatchObject({ held: 1 });
    expect((await w.job(jobId)).lastErrorCode).toBe("content_withdrawn");
    // Letting it continue asks and pays nothing again.
    const paid = inner.requests.length;
    await w.release(jobId);
    const second = createSimulatedSender();
    expect(await w.run(second)).toMatchObject({ held: 1 });
    expect([inner.requests.length, second.requests.length]).toEqual([paid, 0]);
  });

  it("leaves out a withdrawn rule and finishes with the rest", async () => {
    const w = await world();
    const { jobId } = await w.order();
    await w.run(during(() => w.withdraw(COMBINATION)).sender);
    const { out } = await w.read(jobId);
    if (out.status !== "done") throw new Error(out.code);
    expect(out.interpretation.leftOut).toContainEqual(
      expect.objectContaining({ rule: COMBINATION, reason: "withdrawn" }),
    );
  });

  it("holds when a saved answer is gone, and pays again only after a person said so", async () => {
    const w = await world();
    const { jobId } = await w.order();
    await w.store.commit([
      {
        kind: "update",
        table: "jobs",
        rowId: jobId,
        data: { checkpointJson: JSON.stringify({ completed: ["prepare", "calculate"] }) },
      },
    ]);
    const sender = createSimulatedSender();
    expect(await w.run(sender)).toMatchObject({ held: 1 });
    expect((await w.job(jobId)).lastErrorCode).toBe("answer_missing");
    await w.release(jobId);
    expect(await w.run(sender)).toMatchObject({ held: 1 });
    expect(sender.requests).toEqual([]);
    await w.release(jobId, true);
    expect(await w.run(sender)).toMatchObject({ succeeded: 1 });
  });

  it("is worked on by one of two workers, and ends once", async () => {
    const w = await world();
    const { order } = await w.order();
    const senders = [createSimulatedSender(), createSimulatedSender()];
    const counts = await Promise.all(senders.map((sender) => w.run(sender)));
    expect(counts.reduce((sum, c) => sum + c.succeeded, 0)).toBe(1);
    expect(w.rows("calculation_cache")).toHaveLength(senders.flatMap((s) => s.requests).length);
    expect((await w.orders.getById(order.$id))!.status).toBe("delivery_pending");
  });

  it("belongs to one set of rules only", async () => {
    const w = await world();
    const { jobId } = await w.order(BIRTH, { content: { ...w.pin, set: `${SET}-b` } });
    await w.run();
    expect((await w.job(jobId)).lastErrorCode).toBe("content_missing");
  });
});
