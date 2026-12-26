/**
 * The versioned definitions of a product: form, call plan and report. A version is added while it
 * waits for a person, then only its status changes. An order keeps the versions it was placed with.
 * See docs/phase-11/implementation-plan.md section 5.
 */
import {
  AppError,
  validateFormForPlan,
  DEFINITION_KINDS,
  DEFINITION_PARSERS,
  canonicalJson,
  defaultClock,
  definitionChecksum,
  digest,
  isStoreError,
  parseDefinitionPins,
  rowIdFrom,
  type Clock,
  type DefinitionKind,
  type DefinitionOf,
  type DefinitionPin,
  type DefinitionPins,
} from "@arthaveda/core";
import type { Row, RowData, RowStore, TableId } from "../store/port.ts";
import { auditRowId, createAuditRepository } from "./audit.ts";
import type { OrderRecord } from "./orders.ts";
import { listAll } from "./configuration-rows.ts";
import { lostRace, unchanged, update } from "./row-ops.ts";

const TABLES = {
  form: "form_definitions",
  plan: "calculation_plans",
  report: "report_definitions",
  pdf: "pdf_templates",
} as const satisfies Record<DefinitionKind, TableId>;
const PREFIXES = { form: "frm_", plan: "cpl_", report: "rdf_", pdf: "pdt_" } as const;

/** Three rupees for one order, the highest the code allows. A plan row can only lower it. */
const MOST_PER_ORDER_MICROS = 3_000_000;

export interface NewDefinition<K extends DefinitionKind = DefinitionKind> {
  readonly kind: K;
  readonly key: string;
  readonly version: number;
  readonly definition: unknown;
  /** Only for a call plan. */
  readonly maxCostMicros?: number;
}

export const definitionRowId = (kind: DefinitionKind, key: string, version: number) =>
  rowIdFrom(PREFIXES[kind], `${key}:${version}`);

/** Checked, and ready to be saved while it waits for a person. */
export function definitionRow(input: NewDefinition): { readonly rowId: string; data: RowData } {
  const { kind, key, version } = input;
  const definition = DEFINITION_PARSERS[kind](input.definition);
  if (!/^[a-z][a-z0-9_-]{0,63}$/.test(key) || !Number.isSafeInteger(version) || version < 1) {
    throw new AppError("invalid", "Not a name and version of a definition");
  }
  const cost = input.maxCostMicros;
  if (
    kind === "plan"
      ? !Number.isSafeInteger(cost) || cost! < 1 || cost! > MOST_PER_ORDER_MICROS
      : cost !== undefined
  ) {
    throw new AppError("invalid", "The most a plan may cost is not allowed");
  }
  return {
    rowId: definitionRowId(kind, key, version),
    data: {
      defKey: key,
      version,
      status: "in_review",
      definitionJson: canonicalJson(definition),
      checksum: definitionChecksum(kind, key, version, definition),
      ...(kind === "plan" ? { maxCostMicros: cost!, currency: "INR" } : {}),
      ...(kind === "pdf" ? { rendererKey: (definition as DefinitionOf["pdf"]).renderer } : {}),
      rev: 0,
    },
  };
}

export interface LoadedDefinition<K extends DefinitionKind> {
  readonly pin: DefinitionPin;
  readonly key: string;
  readonly status: string;
  readonly definition: DefinitionOf[K];
}
export type LoadedDefinitions = {
  readonly [K in Exclude<DefinitionKind, "pdf">]: LoadedDefinition<K>;
} & { readonly pdf: LoadedDefinition<"pdf"> | null };

const corrupt = () => new AppError("invalid", "A definition was changed", "definition_corrupt");

/** From the saved bytes to every field. A changed row is refused, whoever changed it. */
function readRow<K extends DefinitionKind>(kind: K, row: Row): LoadedDefinition<K> {
  const [key, version] = [String(row.defKey), Number(row.version)];
  let definition: DefinitionOf[K];
  try {
    definition = DEFINITION_PARSERS[kind](JSON.parse(String(row.definitionJson)));
  } catch {
    throw corrupt();
  }
  const checksum = definitionChecksum(kind, key, version, definition);
  if (checksum !== row.checksum || row.$id !== definitionRowId(kind, key, version)) throw corrupt();
  return { pin: { id: row.$id, version, checksum }, key, status: String(row.status), definition };
}

async function readOne<K extends DefinitionKind>(
  store: RowStore,
  kind: K,
  id: string | undefined,
): Promise<LoadedDefinition<K>> {
  const row = id ? await store.get(TABLES[kind], id) : null;
  if (!row) throw new AppError("not_found", "A definition is missing", "definition_missing");
  return readRow(kind, row);
}

async function readAll(
  store: RowStore,
  idOf: (kind: DefinitionKind) => string | undefined,
): Promise<LoadedDefinitions> {
  const pdfId = idOf("pdf");
  const [form, plan, report, pdf] = await Promise.all([
    readOne(store, "form", idOf("form")),
    readOne(store, "plan", idOf("plan")),
    readOne(store, "report", idOf("report")),
    pdfId === undefined ? null : readOne(store, "pdf", pdfId),
  ]);
  return { form, plan, report, pdf };
}

export interface DefinitionIds {
  readonly formDefinitionId?: string;
  readonly calculationPlanId?: string;
  readonly reportDefinitionId?: string;
  readonly pdfTemplateId?: string;
}

async function definitionsOf(store: RowStore, version: DefinitionIds) {
  const ids = {
    form: version.formDefinitionId,
    plan: version.calculationPlanId,
    report: version.reportDefinitionId,
    pdf: version.pdfTemplateId,
  };
  return readAll(store, (kind) => ids[kind]);
}

/**
 * For a page about a report: complete and unchanged, but it may still wait for a person. That
 * lets a product be seen and tried. Nobody can order it, because an order asks the next function.
 */
export async function definitionsToShow(
  store: RowStore,
  version: DefinitionIds,
): Promise<LoadedDefinitions> {
  const all = await definitionsOf(store, version);
  const isUsable = ({ status }: { status: string }) =>
    status === "published" || status === "in_review";
  if (DEFINITION_KINDS.some((kind) => !all[kind] || !isUsable(all[kind]))) {
    throw new AppError("invalid", "A definition is missing or retired", "definition_missing");
  }
  validateFormForPlan(all.form.definition, all.plan.definition);
  return all;
}

/** For a new order: complete, unchanged and published, or there is nothing to sell. */
export async function definitionsForSale(
  store: RowStore,
  version: DefinitionIds,
): Promise<LoadedDefinitions> {
  const all = await definitionsOf(store, version);
  if (DEFINITION_KINDS.some((kind) => all[kind]?.status !== "published")) {
    throw new AppError("invalid", "A definition is not published", "definition_missing");
  }
  return all;
}

/**
 * The newest version of one report that was not retired: what its texts have to serve. With
 * `published` only one that new orders may use.
 */
export async function newestReport(
  store: RowStore,
  key: string,
  only?: "published",
): Promise<LoadedDefinition<"report"> | null> {
  const rows = await store.list(TABLES.report, {
    filters: [{ field: "defKey", op: "eq", value: key }],
    orderBy: { field: "version", direction: "desc" },
    limit: 20,
  });
  const row = rows.find(({ status }) => (only ? status === only : status !== "retired"));
  return row ? readRow("report", row) : null;
}

/** For the choice of a new product version. The words themselves are not read here. */
export async function listDefinitions(store: RowStore) {
  const all = await Promise.all(
    DEFINITION_KINDS.map(async (kind) =>
      (await listAll(store, TABLES[kind])).map((row) => ({
        kind,
        id: row.$id,
        key: String(row.defKey),
        version: Number(row.version),
        status: String(row.status),
      })),
    ),
  );
  return all.flat().sort((a, b) => a.key.localeCompare(b.key) || b.version - a.version);
}

/** The versions an order was placed with, also when they were retired since. */
export async function definitionsFor(
  store: RowStore,
  pins: DefinitionPins,
): Promise<LoadedDefinitions> {
  const all = await readAll(store, (kind) => pins[kind]?.id);
  for (const kind of DEFINITION_KINDS) {
    if (canonicalJson(all[kind]?.pin ?? null) !== canonicalJson(pins[kind] ?? null)) {
      throw corrupt();
    }
  }
  return all;
}

export const pinsOf = ({ form, plan, report, pdf }: LoadedDefinitions): DefinitionPins => ({
  form: form.pin,
  plan: plan.pin,
  report: report.pin,
  ...(pdf ? { pdf: pdf.pin } : {}),
});

/** Null for an order from before the definitions. */
export function definitionPinsOf(
  order: Pick<OrderRecord, "snapshotJson" | "snapshotChecksum">,
): DefinitionPins | null {
  if (digest(order.snapshotJson) !== order.snapshotChecksum) {
    throw new AppError("invalid", "Order snapshot checksum mismatch", "snapshot_corrupt");
  }
  const { definitions } = JSON.parse(order.snapshotJson) as { definitions?: unknown };
  return definitions === undefined ? null : parseDefinitionPins(definitions);
}

/** Adds versions. One that is there already must be the same. */
export async function importDefinitions(
  store: RowStore,
  items: readonly NewDefinition[],
): Promise<{ readonly created: readonly string[]; readonly unchanged: readonly string[] }> {
  const created: string[] = [];
  const same: string[] = [];
  for (const item of items) {
    const { rowId, data } = definitionRow(item);
    const saved = await store.get(TABLES[item.kind], rowId);
    if (saved) {
      const isSame =
        saved.checksum === data.checksum &&
        (saved.maxCostMicros ?? null) === (data.maxCostMicros ?? null);
      if (!isSame) throw new AppError("conflict", "This version exists with other words");
      same.push(rowId);
      continue;
    }
    await store.commit([{ kind: "create", table: TABLES[item.kind], rowId, data }]);
    created.push(rowId);
  }
  return { created, unchanged: same };
}

/** A person puts a version into use, or takes it out of use for new orders. */
export async function decideDefinition(
  deps: { readonly store: RowStore; readonly clock?: Clock },
  input: {
    readonly kind: DefinitionKind;
    readonly id: string;
    readonly to: "published" | "retired";
    readonly actorId: string;
    readonly requestId: string;
  },
): Promise<void> {
  const { store } = deps;
  const clock = deps.clock ?? defaultClock;
  const table = TABLES[input.kind];
  const row = await store.get(table, input.id);
  if (!row) throw new AppError("not_found", "A definition is missing", "definition_missing");
  const loaded = readRow(input.kind, row);
  if (loaded.status === input.to) return;
  const from = input.to === "published" ? ["in_review"] : ["in_review", "published"];
  if (!from.includes(loaded.status)) {
    throw new AppError("invalid_transition", "This version cannot change like that");
  }
  const actionCode = input.to === "published" ? "definition.published" : "definition.retired";
  const nowIso = clock.nowIso();
  try {
    await store.commit([
      unchanged(table, row),
      update(table, row.$id, {
        status: input.to,
        ...(input.to === "published" ? { publishedAt: nowIso, publishedBy: input.actorId } : {}),
      }),
      createAuditRepository({ store, clock }).appendOp(
        {
          actorType: "admin",
          actorId: input.actorId,
          actionCode,
          resourceType: "definition",
          resourceId: row.$id,
          outcome: "success",
          requestId: input.requestId,
          detail: { version: loaded.pin.version, checksum: loaded.pin.checksum },
        },
        auditRowId(input.actorId, actionCode, row.$id),
      ),
    ]);
  } catch (error) {
    if (lostRace(error)) throw new AppError("stale", "The definition changed. Look at it again");
    if (!isStoreError(error) || error.code !== "unknown_outcome") throw error;
    const now = await store.get(table, row.$id);
    if (now?.status !== input.to) {
      throw new AppError("unknown_outcome", "The change could not be confirmed");
    }
  }
}
