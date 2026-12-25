import { ORDER_TRANSITIONS, contentRef, type OrderStatus } from "@arthaveda/core";
import { scopedStore } from "../access.ts";
import type { RowStore } from "../store/port.ts";
import { listAll } from "./configuration-rows.ts";
import { contentPinOf } from "./configured-orders.ts";
import { loadContentRelease, type ContentItem, type ContentPin } from "./content.ts";

const OPEN = (Object.keys(ORDER_TRANSITIONS) as OrderStatus[]).filter(
  (status) => ORDER_TRANSITIONS[status].length > 0,
);

/**
 * How many unfinished orders keep a release that holds this version. Nothing else about an order
 * is returned. An order or a release that cannot be read counts too: it waits in any case.
 */
export async function countOrdersUsing(
  store: RowStore,
  set: string,
  item: Pick<ContentItem, "key" | "language" | "version">,
): Promise<number> {
  const orders = scopedStore(store, "content_impact");
  const reader = scopedStore(store, "content_reader");
  const rows = await Promise.all(
    OPEN.map((status) => listAll(orders, "orders", [{ field: "status", op: "eq", value: status }])),
  );
  const pins = new Map<string, { pin: ContentPin; orders: number }>();
  let unreadable = 0;
  for (const row of rows.flat()) {
    let pin: ContentPin | null;
    try {
      pin = contentPinOf({
        snapshotJson: String(row.snapshotJson),
        snapshotChecksum: String(row.snapshotChecksum),
      });
    } catch {
      unreadable += 1;
      continue;
    }
    if (pin?.set !== set) continue;
    const id = `${pin.release}:${pin.checksum}`;
    pins.set(id, { pin, orders: (pins.get(id)?.orders ?? 0) + 1 });
  }
  const ref = contentRef(item.key, item.language, item.version);
  // One release after the other: each is read in several parts, and too many at once get lost.
  let using = unreadable;
  for (const { pin, orders: count } of pins.values()) {
    const release = await loadContentRelease(reader, pin).catch(() => null);
    const isIn =
      !release ||
      release.rules.some((rule) => contentRef(rule.key, "-", rule.version) === ref) ||
      release.texts.some((text) => contentRef(text.key, text.language, text.version) === ref);
    if (isIn) using += count;
  }
  return using;
}
