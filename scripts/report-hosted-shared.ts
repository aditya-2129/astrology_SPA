/**
 * One made-up, published set of texts and definitions for the hosted checks, so that made-up
 * orders can go all the way to a report. Not product code. Every row carries a made-up name.
 */
import { randomBytes } from "node:crypto";
import { createFixedClock, isAppError, isStoreError, type DefinitionPins } from "@arthaveda/core";
import {
  activeContentPin,
  createContentRepository,
  decideDefinition,
  definitionRowId,
  definitionsForSale,
  importDefinitions,
  pinsOf,
  scopedStore,
  type ContentImport,
  type ContentPin,
  type RowStore,
} from "@arthaveda/database";
import { readDefinitionFile } from "@arthaveda/infrastructure";
import { observed } from "./checkout-hosted-checks.ts";
import type { CalculationCheckInput } from "./astrology-hosted-checks.ts";

export const ACTOR = "hosted-check";
const at = "2090-01-01T00:00:00.000Z";

/** What a person does after "could not be confirmed": the same once more. */
export async function confirmed<T>(action: () => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await action();
    } catch (error) {
      const code = isAppError(error) || isStoreError(error) ? error.code : null;
      if (attempt === 3 || (code !== "unknown_outcome" && code !== "unavailable")) throw error;
    }
  }
}
/** One made-up set of content with its importer and its made-up owner. */
export function contentIn(store: RowStore, set: string) {
  const clock = createFixedClock(at);
  const importer = createContentRepository({
    store: scopedStore(store, "content_import"),
    set,
    clock,
  });
  const owner = createContentRepository({
    store: scopedStore(store, "content_admin"),
    set,
    clock,
  });
  const key = () => `hosted-content-${randomBytes(8).toString("hex")}`;
  return {
    importer,
    owner,
    reader: scopedStore(store, "content_reader"),
    async approveAll() {
      const waiting = (await owner.listItems()).filter((item) => item.status === "ai_checked");
      for (let from = 0; from < waiting.length; from += 45) {
        const items = waiting
          .slice(from, from + 45)
          .map(({ id, rev, checksum }) => ({ id, expectedRev: rev, checksum }));
        await owner.approve({ items, actorId: ACTOR });
      }
      return waiting.length;
    },
    async approval(idempotencyKey = key()) {
      const { checksum, expectedActivation } = await owner.preview();
      return { approvedChecksum: checksum, expectedActivation, idempotencyKey, actorId: ACTOR };
    },
    async withdraw(name: string) {
      const items = (await owner.listItems()).filter((item) => item.key === name);
      for (const { id, rev } of items) {
        await owner.withdraw({ id, expectedRev: rev, reason: "wrong", actorId: ACTOR });
      }
    },
  };
}

/** The definitions of the repository under a made-up name, for a made-up set of texts. */
export async function definitionsIn(
  store: RowStore,
  set: string,
  name = set,
): Promise<DefinitionPins> {
  const items = readDefinitionFile().map((item) => ({
    ...item,
    key: name,
    ...(item.kind === "report"
      ? { definition: { ...(item.definition as object), contentSet: set } }
      : {}),
  }));
  await importDefinitions(scopedStore(store, "definition_import"), items);
  for (const { kind, key, version } of items) {
    await decideDefinition(
      { store: scopedStore(store, "definition_admin"), clock: createFixedClock(at) },
      {
        kind,
        id: definitionRowId(kind, key, version),
        to: "published",
        actorId: ACTOR,
        requestId: "cli_hosted_check",
      },
    );
  }
  const idOf = (kind: "form" | "plan" | "report" | "pdf") => {
    const item = items.find((entry) => entry.kind === kind)!;
    return definitionRowId(kind, item.key, item.version);
  };
  return pinsOf(
    await definitionsForSale(scopedStore(store, "definition_reader"), {
      formDefinitionId: idOf("form"),
      calculationPlanId: idOf("plan"),
      reportDefinitionId: idOf("report"),
      pdfTemplateId: idOf("pdf"),
    }),
  );
}

/** The whole set, published once. Every made-up order of the run may read it. */
export async function publishForChecks(
  input: Pick<CalculationCheckInput, "rows" | "onRow">,
  content: readonly ContentImport[],
) {
  const shared = observed(input.rows, input.onRow);
  const prefix = `test-${randomBytes(4).toString("hex")}`;
  const set = `${prefix}-all`;
  const whole = contentIn(shared.store, set);
  await confirmed(() => whole.importer.importItems(content));
  await confirmed(() => whole.approveAll());
  const approval = await whole.approval();
  await confirmed(() => whole.owner.publish(approval));
  const pin: ContentPin = (await activeContentPin(whole.reader, set))!;
  const definitions = await confirmed(() => definitionsIn(shared.store, set));
  return { shared, prefix, set, whole, pin, extras: { content: pin, definitions } };
}
