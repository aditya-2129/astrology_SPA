/**
 * A tiny made-up second report: other chapters and its own set of texts, with the same engine and
 * no change in the code. And products that cannot be ordered. No network.
 */
import { describe, expect, it } from "vitest";
import {
  isRuleOf,
  parseReportDefinition,
  type ReportDefinition,
  type RuleDefinition,
} from "@arthaveda/core";
import {
  SYNTHETIC_PRODUCT_ID,
  SYNTHETIC_PRODUCT_VERSION_ID,
  activeContentPin,
  createContentRepository,
  definitionRowId,
  decideDefinition,
  importDefinitions,
  scopedStore,
  type ContentImport,
  type RowStore,
} from "@arthaveda/database";
import { fixture, orderInput, publish } from "./config-fixture.ts";
import { Shopper, checkoutFixture, details } from "./checkout-fixture.ts";
import { OWNER, approveAll, contentOf, firstContent, publishNow } from "./content-store-fixture.ts";
import {
  PUBLISHED,
  definitionItems,
  publishedDefinitions,
  withDefinitions,
} from "./published-fixture.ts";
import { CLEAR_BIRTH, reportWorld } from "./report-fixture.ts";

const TINY_SET = "tiny-set";
const CHAPTERS = ["introduction", "keeping_money", "not_told", "how_made"];
const tiny = (report: Record<string, unknown>) => {
  const { chapters } = report as unknown as ReportDefinition;
  Object.assign(report, {
    chapters: chapters.filter(({ key }) => CHAPTERS.includes(key)),
    summary: null,
    languages: ["en"],
    fewestStatements: { exact: 1, rough: 1 },
    mostOnBorder: 100,
  });
};

/** Only the rules and texts that the tiny report needs. */
function tinyContent(report: ReportDefinition): ContentImport[] {
  const all = firstContent();
  const rules = all.filter(
    (item) => item.kind === "rule" && isRuleOf(report, item.definition as RuleDefinition),
  );
  const keys = new Set(rules.map(({ key }) => key));
  const own = new Set(rules.map((rule) => (rule.definition as RuleDefinition).text));
  return [
    ...rules.map((rule) => {
      const definition = rule.definition as RuleDefinition;
      const known = (list: readonly string[]) => list.filter((key) => keys.has(key));
      return {
        ...rule,
        definition: {
          ...definition,
          replaces: known(definition.replaces),
          together: known(definition.together),
        },
      } as ContentImport;
    }),
    ...all.filter(
      (item) =>
        item.kind === "text" && (own.has(item.key) || /^(frame|title|words)\./.test(item.key)),
    ),
  ];
}

async function publishTiny(store: RowStore) {
  const { ids, pins } = await publishedDefinitions(store, 1, tiny, TINY_SET, "tiny_report");
  const report = parseReportDefinition(
    definitionItems(1, tiny, TINY_SET).find(({ kind }) => kind === "report")!.definition,
  );
  const { importer, owner, reader } = contentOf(store, TINY_SET);
  await importer.importItems(tinyContent(report));
  await approveAll(owner);
  await publishNow(owner);
  return { ids, pins, report, pin: (await activeContentPin(reader, TINY_SET))! };
}

describe("a second product", () => {
  it("gets its own chapters and texts from the same engine", async () => {
    const w = await reportWorld();
    const second = await publishTiny(w.store);
    const first = await w.order(CLEAR_BIRTH);
    const { order } = await w.order(CLEAR_BIRTH, {
      content: second.pin,
      definitions: second.pins,
    });
    expect(await w.run()).toMatchObject({ succeeded: 2, held: 0 });
    const small = await w.saved(order.$id);
    expect(small.chapters.map((c) => c.key)).toEqual(CHAPTERS);
    expect(small.chapters[1]!.statements.length).toBeGreaterThan(0);
    expect(small.versions).toMatchObject({
      report: second.pins.report,
      content: { release: 1, checksum: second.pin.checksum },
    });
    // The other report is untouched by it.
    const large = await w.saved(first.order.$id);
    expect(large.chapters).toHaveLength(13);
    expect(await w.deliver()).toMatchObject({ succeeded: 2 });
  });

  it("offers its own languages, precisions and margins, and takes no others", async () => {
    const start = (await (async () => {
      const f = await fixture({ forSale: true, publishSeed: false });
      const items = definitionItems(2, tiny).map((item) =>
        item.kind === "form"
          ? { ...item, definition: { ...(item.definition as object), margins: [5] } }
          : item,
      );
      await importDefinitions(scopedStore(f.store, "definition_import"), items);
      const ids = Object.fromEntries(
        items.map(({ kind, key, version }) => [kind, definitionRowId(kind, key, version)]),
      );
      for (const { kind } of items) {
        await decideDefinition(
          { store: scopedStore(f.store, "definition_admin") },
          { kind, id: ids[kind]!, to: "published", actorId: OWNER, requestId: "req-second" },
        );
      }
      await withDefinitions(f.store, {
        formDefinitionId: ids.form,
        calculationPlanId: ids.plan,
        reportDefinitionId: ids.report,
        pdfTemplateId: ids.pdf,
      });
      return f.store.snapshot();
    })())!;
    const f = await checkoutFixture({ store: { start } });
    const shopper = new Shopper(f);
    const { ref } = (await shopper.start()).data;
    const { subject } = details();
    const rough = (marginMinutes: 5 | 15) =>
      shopper.submit(ref, {
        subject: { ...subject, timePrecision: "approximate", marginMinutes },
      });
    expect(await rough(15)).toMatchObject({ status: 400, code: "invalid_request" });
    expect(f.rows("orders")).toHaveLength(0);
    expect((await rough(5)).status).toBe(200);
  });
});

describe("a product that is not complete", () => {
  const forSale = () => fixture({ forSale: true });
  const retire = (store: RowStore, kind: "form" | "plan" | "report") =>
    decideDefinition(
      { store: scopedStore(store, "definition_admin") },
      {
        kind,
        id: PUBLISHED.definitions.pins[kind].id,
        to: "retired",
        actorId: OWNER,
        requestId: "req-retire",
      },
    );

  it("cannot be ordered without definitions, or once one of them was retired", async () => {
    const bare = await fixture();
    await expect(bare.orders.create(orderInput())).rejects.toMatchObject({
      detailCode: "definition_missing",
    });
    for (const kind of ["form", "plan", "report"] as const) {
      const f = await forSale();
      const { order } = await f.orders.create(orderInput());
      await retire(f.store, kind);
      const writes = f.store.writeCount;
      await expect(f.orders.create(orderInput()), kind).rejects.toMatchObject({
        detailCode: "definition_missing",
      });
      expect(f.store.writeCount).toBe(writes);
      expect(JSON.parse(order.snapshotJson).definitions).toEqual(PUBLISHED.definitions.pins);
    }
  });

  it("cannot be ordered in a language that its report does not have", async () => {
    const f = await forSale();
    await expect(f.orders.create({ ...orderInput(), languageCode: "mr" })).rejects.toMatchObject({
      code: "invalid",
    });
  });

  it("cannot be published either, while settings around an old one still can", async () => {
    const f = await fixture();
    const row = (await f.store.get("product_versions", SYNTHETIC_PRODUCT_VERSION_ID))!;
    await publish(f.repo, {});
    const { $id, $sequence, $createdAt, $updatedAt, ...data } = row;
    void [$id, $sequence, $createdAt, $updatedAt];
    const add = (rowId: string, version: number, more: object) =>
      f.store.commit([
        { kind: "create", table: "product_versions", rowId, data: { ...data, version, ...more } },
      ]);
    await add("version-bare", 2, {});
    // A version nobody chose changes nothing.
    expect((await f.repo.preview({})).content.productVersions).toHaveLength(1);
    const products = [{ id: SYNTHETIC_PRODUCT_ID, versionId: "version-bare" }];
    const missing = { detailCode: "definition_missing" };
    await expect(f.repo.preview({ products })).rejects.toMatchObject(missing);
    const { ids } = await publishedDefinitions(f.store);
    const fill = (rowId: string, more: object) =>
      f.store.commit([{ kind: "update", table: "product_versions", rowId, data: { ...more } }]);
    await fill("version-bare", { ...ids, reportDefinitionId: null });
    await expect(f.repo.preview({ products })).rejects.toMatchObject(missing);
    await fill("version-bare", ids);
    const { content } = await f.repo.preview({ products });
    expect(content.productVersions).toMatchObject([{ id: "version-bare" }]);
  });
});

it("has the texts of one set only: another set is never used for an order", async () => {
  const f = await fixture({ forSale: true });
  const other = createContentRepository({
    store: scopedStore(f.store, "content_admin"),
    set: "other-set",
  });
  expect(await other.listItems()).toEqual([]);
  const { order } = await f.orders.create(orderInput());
  expect(JSON.parse(order.snapshotJson).content).toEqual(PUBLISHED.pin);
});
