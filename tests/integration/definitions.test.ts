/** Versions of the definitions in the store: added, published, retired, and never changed. */
import { DEFINITION_KINDS, createFixedClock, digest } from "@arthaveda/core";
import {
  MemoryRowStore,
  decideDefinition,
  definitionPinsOf,
  definitionRowId,
  definitionsFor,
  definitionsForSale,
  importDefinitions,
  pinsOf,
  scopedStore,
  type NewDefinition,
} from "@arthaveda/database";
import { describe, expect, it } from "vitest";
import { readContent } from "../unit/content-fixture.ts";

const NOW = "2026-12-26T09:00:00.000Z";
const KINDS = DEFINITION_KINDS;
const file = readContent("definitions.json") as Record<
  (typeof KINDS)[number],
  Omit<NewDefinition, "kind">
>;
const items = KINDS.map((kind) => ({ ...file[kind], kind }));
const ids = {
  formDefinitionId: definitionRowId("form", file.form.key, 1),
  calculationPlanId: definitionRowId("plan", file.plan.key, 1),
  reportDefinitionId: definitionRowId("report", file.report.key, 1),
  pdfTemplateId: definitionRowId("pdf", file.pdf.key, 1),
};
const idOf = {
  form: ids.formDefinitionId,
  plan: ids.calculationPlanId,
  report: ids.reportDefinitionId,
  pdf: ids.pdfTemplateId,
};
const code = (detailCode: string) => expect.objectContaining({ detailCode }) as Error;

async function world() {
  const store = new MemoryRowStore({ now: () => NOW });
  const adding = scopedStore(store, "definition_import");
  const admin = scopedStore(store, "definition_admin");
  const reader = scopedStore(store, "definition_reader");
  await importDefinitions(adding, items);
  const decide = (kind: (typeof KINDS)[number], to: "published" | "retired") =>
    decideDefinition(
      { store: admin, clock: createFixedClock(NOW) },
      { kind, id: idOf[kind], to, actorId: "made-up-owner", requestId: `req-${kind}-${to}` },
    );
  return { store, adding, admin, reader, decide };
}

describe("definitions in the store", () => {
  it("are not enough for a sale without the PDF template", async () => {
    const { reader, decide } = await world();
    for (const kind of KINDS) if (kind !== "pdf") await decide(kind, "published");
    await expect(definitionsForSale(reader, ids)).rejects.toThrow(code("definition_missing"));
    await decide("pdf", "published");
    expect((await definitionsForSale(reader, ids)).pdf?.definition.renderer).toBe("typst-report-1");
    const without = { ...ids, pdfTemplateId: undefined };
    await expect(definitionsForSale(reader, without)).rejects.toThrow(code("definition_missing"));
  });

  it("wait for a person, are then sold, and stay readable for old orders", async () => {
    const { store, adding, reader, decide } = await world();
    expect((await importDefinitions(adding, items)).created).toEqual([]);
    await expect(definitionsForSale(reader, ids)).rejects.toThrow(code("definition_missing"));
    for (const kind of KINDS) await decide(kind, "published");
    const sold = await definitionsForSale(reader, ids);
    const pins = pinsOf(sold);
    expect(sold.report.definition.chapters).toHaveLength(13);
    await decide("report", "published"); // Twice is the same as once.
    await decide("report", "retired");
    await expect(definitionsForSale(reader, ids)).rejects.toThrow(code("definition_missing"));
    expect(pinsOf(await definitionsFor(reader, pins))).toEqual(pins);
    await expect(decide("report", "published")).rejects.toMatchObject({
      code: "invalid_transition",
    });
    const audit = (await store.list("audit_logs", {})).map((row) => row.actionCode).sort();
    expect(audit).toEqual([...KINDS.map(() => "definition.published"), "definition.retired"]);
  });

  it("refuse the same version with other words, and a dearer plan", async () => {
    const { adding } = await world();
    const report = items[2]!;
    const other = { ...(report.definition as object), mostOnBorder: 9 };
    await expect(
      importDefinitions(adding, [{ ...report, definition: other }]),
    ).rejects.toMatchObject({ code: "conflict" });
    const dear = { ...items[1]!, version: 2, maxCostMicros: 3_000_001 };
    await expect(importDefinitions(adding, [dear])).rejects.toMatchObject({ code: "invalid" });
  });

  it("hold when a row was changed, or an order names another checksum", async () => {
    const { store, reader, decide } = await world();
    for (const kind of KINDS) await decide(kind, "published");
    const pins = pinsOf(await definitionsForSale(reader, ids));
    const wrong = { ...pins, plan: { ...pins.plan, checksum: "0".repeat(64) } };
    await expect(definitionsFor(reader, wrong)).rejects.toThrow(code("definition_corrupt"));
    const gone = { ...pins, form: { ...pins.form, id: "frm_not_there" } };
    await expect(definitionsFor(reader, gone)).rejects.toThrow(code("definition_missing"));
    // An order from before the PDF names no template, and gets none.
    const { pdf, ...older } = pins;
    expect(pdf).toMatchObject({ version: 1 });
    expect((await definitionsFor(reader, older)).pdf).toBeNull();
    const row = (await store.get("report_definitions", ids.reportDefinitionId))!;
    await store.commit([
      {
        kind: "update",
        table: "report_definitions",
        rowId: row.$id,
        data: { definitionJson: String(row.definitionJson).replace('"few":2', '"few":1') },
      },
    ]);
    await expect(definitionsFor(reader, pins)).rejects.toThrow(code("definition_corrupt"));
    await expect(decide("report", "retired")).rejects.toThrow(code("definition_corrupt"));
  });

  it("can be published by nobody but the admin, and changed by nobody", async () => {
    const { adding, admin, reader } = await world();
    const change = (data: Record<string, unknown>) =>
      [
        {
          kind: "update" as const,
          table: "report_definitions" as const,
          rowId: ids.reportDefinitionId,
          data: data as never,
        },
      ] as const;
    for (const store of [adding, reader]) {
      await expect(store.commit(change({ status: "published" }))).rejects.toThrow();
    }
    for (const data of [
      { definitionJson: "{}" },
      { status: "published", checksum: "x" },
      { status: "in_review" },
    ]) {
      await expect(admin.commit(change(data))).rejects.toThrow();
    }
  });

  it("are read from an order only while its snapshot is unchanged", () => {
    const pin = { id: "frm_abcdefgh12", version: 1, checksum: "a".repeat(64) };
    const definitions = { form: pin, plan: pin, report: pin };
    const snapshotJson = JSON.stringify({ definitions });
    const order = { snapshotJson, snapshotChecksum: digest(snapshotJson) };
    expect(definitionPinsOf(order)).toEqual(definitions);
    expect(definitionPinsOf({ snapshotJson: "{}", snapshotChecksum: digest("{}") })).toBeNull();
    expect(() => definitionPinsOf({ ...order, snapshotChecksum: digest("x") })).toThrow(
      code("snapshot_corrupt"),
    );
  });
});
