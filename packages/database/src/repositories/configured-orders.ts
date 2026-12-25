/** Synthetic order creation pinned to the published configuration. */
import {
  AppError,
  digest,
  digestCanonical,
  isAppError,
  rowIdFrom,
  textsNeededBy,
  type Clock,
  type IdSource,
} from "@arthaveda/core";
import type { RowStore } from "../store/port.ts";
import { contentForNewOrder, type ContentPin } from "./content.ts";
import { definitionsForSale, pinsOf, type DefinitionIds } from "./definitions.ts";
import {
  createConfigurationReader,
  type ConfigurationPins,
  type ConfigurationReader,
} from "./configuration-reader.ts";
import {
  createOrdersRepository,
  type CreateOrderWithJobResult,
  type OrderRecord,
  type RelatedRecords,
} from "./orders.ts";

/** The content release an order was placed with. Null: there was none. */
export function contentPinOf(
  order: Pick<OrderRecord, "snapshotJson" | "snapshotChecksum">,
): ContentPin | null {
  if (digest(order.snapshotJson) !== order.snapshotChecksum) {
    throw new AppError("invalid", "Order snapshot checksum mismatch", "snapshot_corrupt");
  }
  const { content } = JSON.parse(order.snapshotJson) as { content?: Partial<ContentPin> };
  if (content === undefined) return null;
  const { set, release, checksum } = content;
  if (typeof set !== "string" || !Number.isSafeInteger(release) || typeof checksum !== "string") {
    throw new AppError("invalid", "The order's content release is not readable", "content_corrupt");
  }
  return { set, release: release!, checksum };
}

/**
 * Everything a new order is bound to besides the settings: the form, the call plan, the report and
 * its texts. Incomplete, not published or without one needed text: there is nothing to order.
 */
export async function reportForNewOrder(store: RowStore, version: DefinitionIds, language: string) {
  const all = await definitionsForSale(store, version);
  const report = all.report.definition;
  if (!report.languages.some((offered) => offered === language)) {
    throw new AppError("invalid", "The report has no such language", "language_missing");
  }
  const content = await contentForNewOrder(
    store,
    report.contentSet,
    language,
    textsNeededBy(report),
  );
  return { form: all.form.definition, definitions: pinsOf(all), content };
}

export interface ConfiguredOrderInput {
  readonly idempotencyKey: string;
  readonly productId: string;
  readonly productVersionId?: string;
  readonly languageCode: string;
  /** Replaces the plain digest when the request holds personal details. */
  readonly requestDigest?: string;
  readonly related?: RelatedRecords;
}

export function createConfiguredOrders(deps: {
  store: RowStore;
  /** Reads the definitions, rules and texts of a report. The store of a guest cannot. */
  content?: RowStore;
  reader?: ConfigurationReader;
  clock?: Clock;
  idSource?: IdSource;
}) {
  const reader = deps.reader ?? createConfigurationReader({ store: deps.store });
  const orders = createOrdersRepository(deps);

  /** Refuses a snapshot that no longer matches the checksum stored with the order. */
  function readSnapshot(order: OrderRecord) {
    if (digest(order.snapshotJson) !== order.snapshotChecksum) {
      throw new AppError("invalid", "Order snapshot checksum mismatch", "snapshot_corrupt");
    }
    return JSON.parse(order.snapshotJson) as {
      request?: { digest?: string };
      configuration?: ConfigurationPins;
    };
  }

  function replay(order: OrderRecord, requestDigest: string): CreateOrderWithJobResult {
    const snapshot = readSnapshot(order);
    if (snapshot.request?.digest !== requestDigest) {
      throw new AppError("idempotency_mismatch", "Idempotency key reused with a different request");
    }
    const jobId = rowIdFrom("job_", `${order.$id}:synthetic_report:1`);
    return { order, jobId, replayed: true };
  }

  const digestOf = (input: ConfiguredOrderInput) =>
    input.requestDigest ??
    digestCanonical({
      productId: input.productId,
      productVersionId: input.productVersionId ?? null,
      languageCode: input.languageCode,
    });

  /** The saved order for this key, before any current configuration. Null when there is none. */
  async function existing(input: ConfiguredOrderInput): Promise<CreateOrderWithJobResult | null> {
    const order = await orders.getById(rowIdFrom("ord_", input.idempotencyKey));
    return order ? replay(order, digestOf(input)) : null;
  }

  async function create(input: ConfiguredOrderInput): Promise<CreateOrderWithJobResult> {
    if (!input.idempotencyKey || input.idempotencyKey.length < 16) {
      throw new AppError("invalid", "idempotencyKey must be at least 16 characters");
    }
    const orderId = rowIdFrom("ord_", input.idempotencyKey);
    const requestDigest = digestOf(input);

    // A retry is answered from the order itself, before any current configuration.
    const saved = await existing(input);
    if (saved) return saved;

    try {
      const { version, values, pins } = await reader.forNewOrder(input);
      const { definitions, content } = await reportForNewOrder(
        deps.content ?? deps.store,
        version,
        input.languageCode,
      );
      return await orders.createWithJob({
        idempotencyKey: input.idempotencyKey,
        productId: input.productId,
        productVersionId: version.id,
        languageCode: input.languageCode,
        priceMinor: version.priceMinor,
        currency: version.currency,
        snapshot: {
          productId: input.productId,
          productVersionId: version.id,
          request: { digest: requestDigest },
          configuration: pins,
          // What it keeps until it is finished, whatever is published meanwhile.
          definitions,
          content,
        },
        jobKind: "synthetic_report",
        maxAttempts: (values["retry.jobs"] as { maxAttempts: number }).maxAttempts,
        isSynthetic: true,
        ...(input.related ? { related: input.related } : {}),
      });
    } catch (error) {
      // A concurrent copy of this request may have won under another release.
      const winner = isAppError(error) ? await orders.getById(orderId) : null;
      if (winner) return replay(winner, requestDigest);
      throw error;
    }
  }

  /** Historical lookup: the settings pinned on an order. */
  async function settingsFor(orderId: string) {
    const order = await orders.getById(orderId);
    if (!order) throw new AppError("not_found", "Order does not exist");
    const snapshot = readSnapshot(order);
    if (!snapshot.configuration) {
      throw new AppError("not_found", "Order has no pinned configuration");
    }
    if (snapshot.configuration.productVersion?.id !== order.productVersionId) {
      throw new AppError("invalid", "Pinned product version mismatch", "config_corrupt");
    }
    return reader.forPins(order.productId, snapshot.configuration);
  }

  return { create, existing, settingsFor };
}
