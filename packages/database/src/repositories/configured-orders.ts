/** Synthetic order creation pinned to the published configuration. */
import {
  AppError,
  digest,
  digestCanonical,
  isAppError,
  rowIdFrom,
  type Clock,
  type IdSource,
} from "@arthaveda/core";
import type { RowStore } from "../store/port.ts";
import {
  createConfigurationReader,
  type ConfigurationPins,
  type ConfigurationReader,
} from "./configuration-reader.ts";
import {
  createOrdersRepository,
  type CreateOrderWithJobResult,
  type OrderRecord,
} from "./orders.ts";

export interface ConfiguredOrderInput {
  readonly idempotencyKey: string;
  readonly productId: string;
  readonly productVersionId?: string;
  readonly languageCode: string;
}

export function createConfiguredOrders(deps: {
  store: RowStore;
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

  async function create(input: ConfiguredOrderInput): Promise<CreateOrderWithJobResult> {
    if (!input.idempotencyKey || input.idempotencyKey.length < 16) {
      throw new AppError("invalid", "idempotencyKey must be at least 16 characters");
    }
    const orderId = rowIdFrom("ord_", input.idempotencyKey);
    const requestDigest = digestCanonical({
      productId: input.productId,
      productVersionId: input.productVersionId ?? null,
      languageCode: input.languageCode,
    });

    // A retry is answered from the order itself, before any current configuration.
    const existing = await orders.getById(orderId);
    if (existing) return replay(existing, requestDigest);

    try {
      const { version, values, pins } = await reader.forNewOrder(input);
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
        },
        jobKind: "synthetic_report",
        maxAttempts: (values["retry.jobs"] as { maxAttempts: number }).maxAttempts,
        isSynthetic: true,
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

  return { create, settingsFor };
}
