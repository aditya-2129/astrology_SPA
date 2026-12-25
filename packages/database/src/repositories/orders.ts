import {
  AppError,
  canonicalJson,
  defaultClock,
  defaultIdSource,
  digest,
  digestCanonical,
  isStoreError,
  rowIdFrom,
  type Clock,
  type IdSource,
  type OrderStatus,
} from "@arthaveda/core";
import type { Row, RowOperation, RowStore } from "../store/port.ts";

export interface OrderRecord {
  readonly $id: string;
  readonly orderNumber: string;
  readonly idempotencyHash: string;
  readonly requestHash: string;
  readonly status: OrderStatus;
  readonly productId: string;
  readonly productVersionId: string;
  readonly customerId?: string;
  readonly birthProfileId?: string;
  /** The saved report that counts. Older ones stay, but are never delivered. */
  readonly currentReportId?: string;
  readonly languageCode: string;
  readonly priceMinor: number;
  readonly currency: string;
  readonly snapshotJson: string;
  readonly snapshotChecksum: string;
  readonly isSynthetic: boolean;
  readonly failureCode?: string;
  readonly placedAt: string;
  readonly closedAt?: string;
  readonly rev: number;
}

/** Rows saved together with an order: all of them or none. */
export interface RelatedRecords {
  readonly customerId: string;
  readonly birthProfileId: string;
  readonly rows: (placedAt: string) => readonly RowOperation[];
}

export interface CreateOrderWithJobInput {
  readonly idempotencyKey: string;
  readonly productId: string;
  readonly productVersionId: string;
  readonly languageCode: string;
  readonly priceMinor: number;
  readonly currency: string;
  readonly snapshot: Record<string, unknown>;
  readonly jobKind: "synthetic_report" | "synthetic_delivery";
  readonly queue?: "report" | "delivery";
  readonly initialStage?: string;
  readonly maxAttempts?: number;
  readonly isSynthetic: boolean;
  readonly related?: RelatedRecords;
}

export interface CreateOrderWithJobResult {
  readonly order: OrderRecord;
  readonly jobId: string;
  readonly replayed: boolean;
}

export function rowToOrder(row: Row): OrderRecord {
  return {
    $id: row.$id,
    orderNumber: String(row.orderNumber),
    idempotencyHash: String(row.idempotencyHash),
    requestHash: String(row.requestHash),
    status: row.status as OrderStatus,
    productId: String(row.productId),
    productVersionId: String(row.productVersionId),
    ...(typeof row.customerId === "string" ? { customerId: row.customerId } : {}),
    ...(typeof row.birthProfileId === "string" ? { birthProfileId: row.birthProfileId } : {}),
    ...(typeof row.currentReportId === "string" ? { currentReportId: row.currentReportId } : {}),
    languageCode: String(row.languageCode),
    priceMinor: Number(row.priceMinor),
    currency: String(row.currency),
    snapshotJson: String(row.snapshotJson),
    snapshotChecksum: String(row.snapshotChecksum),
    isSynthetic: Boolean(row.isSynthetic),
    ...(typeof row.failureCode === "string" ? { failureCode: row.failureCode } : {}),
    placedAt: String(row.placedAt),
    ...(typeof row.closedAt === "string" ? { closedAt: row.closedAt } : {}),
    rev: Number(row.rev),
  };
}

/** The first job of an order. Its ID follows from the order, so it can be read without a search. */
export const firstJobId = (orderId: string, kind: CreateOrderWithJobInput["jobKind"]) =>
  rowIdFrom("job_", `${orderId}:${kind}:1`);

function makeOrderNumber(idSource: IdSource): string {
  return `AV-S-${idSource.randomHex(6).toUpperCase()}`;
}

export interface OrdersRepositoryDeps {
  readonly store: RowStore;
  readonly clock?: Clock;
  readonly idSource?: IdSource;
}

export function createOrdersRepository(deps: OrdersRepositoryDeps) {
  const clock = deps.clock ?? defaultClock;
  const idSource = deps.idSource ?? defaultIdSource;
  const { store } = deps;

  async function createWithJob(input: CreateOrderWithJobInput): Promise<CreateOrderWithJobResult> {
    if (!input.isSynthetic) {
      throw new AppError("invalid", "Phase 02 accepts synthetic orders only");
    }
    if (!input.idempotencyKey || input.idempotencyKey.length < 16) {
      throw new AppError("invalid", "idempotencyKey must be at least 16 characters");
    }

    const orderId = rowIdFrom("ord_", input.idempotencyKey);
    const idempotencyHash = digest(input.idempotencyKey);
    const snapshotJson = canonicalJson(input.snapshot);
    const snapshotChecksum = digest(snapshotJson);
    const requestHash = digestCanonical({
      productId: input.productId,
      productVersionId: input.productVersionId,
      languageCode: input.languageCode,
      priceMinor: input.priceMinor,
      currency: input.currency,
      snapshotChecksum,
      jobKind: input.jobKind,
      isSynthetic: input.isSynthetic,
    });

    const jobKey = `${orderId}:${input.jobKind}:1`;
    const jobId = firstJobId(orderId, input.jobKind);
    const queue = input.queue ?? (input.jobKind === "synthetic_delivery" ? "delivery" : "report");
    const placedAt = clock.nowIso();
    const { related } = input;
    const relatedRows = related?.rows(placedAt) ?? [];

    let orderNumberRetries = 0;
    let unknownRetries = 0;
    let orderNumber = makeOrderNumber(idSource);

    for (;;) {
      try {
        await store.commit([
          {
            kind: "create",
            table: "orders",
            rowId: orderId,
            data: {
              orderNumber,
              idempotencyHash,
              requestHash,
              status: "queued",
              productId: input.productId,
              productVersionId: input.productVersionId,
              ...(related
                ? { customerId: related.customerId, birthProfileId: related.birthProfileId }
                : {}),
              languageCode: input.languageCode,
              priceMinor: input.priceMinor,
              currency: input.currency,
              snapshotJson,
              snapshotChecksum,
              isSynthetic: true,
              placedAt,
              rev: 0,
            },
          },
          {
            kind: "create",
            table: "jobs",
            rowId: jobId,
            data: {
              jobKey,
              orderId,
              queue,
              kind: input.jobKind,
              status: "queued",
              stage: input.initialStage ?? "start",
              attempt: 0,
              maxAttempts: input.maxAttempts ?? 5,
              nextActionAt: placedAt,
              isSynthetic: true,
              rev: 0,
            },
          },
          ...relatedRows,
        ]);

        const created = await store.get("orders", orderId);
        if (!created) {
          throw new AppError("unknown_outcome", "Order missing after commit");
        }
        return { order: rowToOrder(created), jobId, replayed: false };
      } catch (error) {
        if (
          !isStoreError(error) ||
          (error.code !== "conflict" && error.code !== "unknown_outcome")
        ) {
          throw error;
        }

        const existing = await store.get("orders", orderId);
        if (existing) {
          const order = rowToOrder(existing);
          if (order.requestHash !== requestHash) {
            throw new AppError(
              "idempotency_mismatch",
              "Idempotency key reused with a different request",
            );
          }
          return { order, jobId, replayed: true };
        }

        if (error.code === "conflict") {
          orderNumberRetries += 1;
          if (orderNumberRetries > 3) {
            throw new AppError("conflict", "Exceeded order number collision retries");
          }
          orderNumber = makeOrderNumber(idSource);
          continue;
        }

        unknownRetries += 1;
        if (unknownRetries > 3) {
          throw new AppError("unknown_outcome", "Order commit outcome remained unknown");
        }
      }
    }
  }

  async function getById(orderId: string): Promise<OrderRecord | null> {
    const row = await store.get("orders", orderId);
    return row ? rowToOrder(row) : null;
  }

  return { createWithJob, getById };
}
