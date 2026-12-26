/** Texts and definitions of the repository, published once for all tests of a file. No network. */
import {
  MemoryRowStore,
  SYNTHETIC_PRODUCT_VERSION_ID,
  decideDefinition,
  definitionRowId,
  definitionsForSale,
  importDefinitions,
  pinsOf,
  scopedStore,
  type NewDefinition,
  type RowStore,
} from "@arthaveda/database";
import { DEFINITION_KINDS } from "@arthaveda/core";
import { readContent } from "../unit/content-fixture.ts";
import { OWNER, SET, publishedContent } from "./content-store-fixture.ts";

const KINDS = DEFINITION_KINDS;
/** Not the name of the real ones, so a test can have both. */
const KEY = "test_report";
/** The definitions of the repository, for another set of texts and with small changes. */
export function definitionItems(
  version = 1,
  change: (report: Record<string, unknown>) => void = () => undefined,
  set: string = SET,
  key: string = KEY,
): NewDefinition[] {
  const file = structuredClone(readContent("definitions.json")) as Record<
    (typeof KINDS)[number],
    Omit<NewDefinition, "kind"> & { definition: Record<string, unknown> }
  >;
  file.report.definition.contentSet = set;
  change(file.report.definition);
  return KINDS.map((kind) => ({ ...file[kind], kind, key, version }));
}

/** Imported and published by a made-up owner. */
export async function publishedDefinitions(
  store: RowStore,
  ...of: Parameters<typeof definitionItems>
) {
  const items = definitionItems(...of);
  await importDefinitions(scopedStore(store, "definition_import"), items);
  const idOf = (at: number) => definitionRowId(items[at]!.kind, items[at]!.key, items[at]!.version);
  for (const [at, { kind }] of items.entries()) {
    await decideDefinition(
      { store: scopedStore(store, "definition_admin") },
      { kind, id: idOf(at), to: "published", actorId: OWNER, requestId: "req-definitions" },
    );
  }
  const ids = {
    formDefinitionId: idOf(0),
    calculationPlanId: idOf(1),
    reportDefinitionId: idOf(2),
    pdfTemplateId: idOf(3),
  };
  const pins = pinsOf(await definitionsForSale(scopedStore(store, "definition_reader"), ids));
  return { ids, pins };
}

/** Each test starts from a copy of these rows. */
export const PUBLISHED = await (async () => {
  const store = new MemoryRowStore();
  const { first, pin } = await publishedContent(store);
  const definitions = await publishedDefinitions(store);
  return { first, pin, definitions, start: store.snapshot() };
})();

/** A version of the made-up product that can be ordered: it names all four definitions. */
export const withDefinitions = (store: RowStore, ids: object = PUBLISHED.definitions.ids) =>
  store.commit([
    {
      kind: "update",
      table: "product_versions",
      rowId: SYNTHETIC_PRODUCT_VERSION_ID,
      data: { ...ids },
    },
  ]);
