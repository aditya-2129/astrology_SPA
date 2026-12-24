/** Small building blocks for transactions that must not overwrite someone else's change. */
import { isStoreError } from "@arthaveda/core";
import type { RowData, RowOperation, TableId } from "../store/port.ts";

/** Fails the whole transaction if someone else changed the row since it was read. */
export const unchanged = (table: TableId, row: { $id: string; rev?: unknown }): RowOperation => ({
  kind: "increment",
  table,
  rowId: row.$id,
  column: "rev",
  by: 1,
  max: Number(row.rev) + 1,
});

export const update = (table: TableId, rowId: string, data: RowData): RowOperation => ({
  kind: "update",
  table,
  rowId,
  data,
});

/** Someone else changed a row first, so nothing of this transaction was saved. */
export const lostRace = (error: unknown) =>
  isStoreError(error) && (error.code === "limit" || error.code === "conflict");
