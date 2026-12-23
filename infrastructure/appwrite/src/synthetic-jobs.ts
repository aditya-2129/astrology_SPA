/** Synthetic jobs that are due now, for watching the deployed Functions (H-11). */
import { defaultIdSource, type IdSource } from "@arthaveda/core";
import {
  buildSyntheticOrderInput,
  createOrdersRepository,
  type RowStore,
} from "@arthaveda/database";

export const ENQUEUE_COUNT = 3;

export async function enqueueSyntheticJobs(store: RowStore, idSource: IdSource = defaultIdSource) {
  const orders = createOrdersRepository({ store });
  const tag = idSource.randomHex(8);
  const created: { orderId: string; jobId: string }[] = [];
  for (let n = 1; n <= ENQUEUE_COUNT; n += 1) {
    const { order, jobId } = await orders.createWithJob(
      buildSyntheticOrderInput(`syn-run-${tag}-${n}`),
    );
    created.push({ orderId: order.$id, jobId });
  }
  return created;
}

/** Jobs from `check` are dated 2000 or 2099, so this window holds only enqueued work. */
export async function readSyntheticJobs(store: RowStore) {
  const jobs = await store.list("jobs", {
    filters: [
      { field: "nextActionAt", op: "gt", value: "2001-01-01T00:00:00.000Z" },
      { field: "nextActionAt", op: "lt", value: "2090-01-01T00:00:00.000Z" },
      { field: "isSynthetic", op: "eq", value: true },
    ],
    orderBy: { field: "nextActionAt", direction: "desc" },
    limit: 20,
  });
  const report = [];
  for (const job of jobs) {
    const order = await store.get("orders", String(job.orderId));
    report.push({
      jobId: job.$id,
      orderId: job.orderId,
      queue: job.queue,
      status: job.status,
      stage: job.stage,
      attempt: job.attempt,
      lastErrorCode: job.lastErrorCode ?? null,
      startedAt: job.startedAt ?? null,
      finishedAt: job.finishedAt ?? null,
      orderStatus: order?.status ?? null,
    });
  }
  return report;
}
