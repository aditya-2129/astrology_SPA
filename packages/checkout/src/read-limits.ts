import { networkOf } from "@arthaveda/core";
import { CheckoutError } from "./errors.ts";
import { limitTag, type CheckoutRuntime } from "./runtime.ts";

const limits = {
  form: 60,
  search: 120,
  birth: 45,
  submit: 45,
  status: 120,
  transfer: 15,
  profile: 30,
};
type Action = keyof typeof limits;
interface Window {
  minute: number;
  total: number;
  networks: Map<string, number>;
}
const byClock = new WeakMap<CheckoutRuntime["clock"], Map<Action, Window>>();

// Bound both CPU and memory before doing any database reads. Durable order and
// file limits remain authoritative across server instances.
export function checkBurst(runtime: CheckoutRuntime, action: Action) {
  const windows = byClock.get(runtime.clock) ?? new Map<Action, Window>();
  byClock.set(runtime.clock, windows);
  const now = runtime.clock.nowMs();
  const minute = Math.floor(now / 60000);
  let bucket = windows.get(action);
  if (!bucket || bucket.minute !== minute) {
    bucket = { minute, total: 0, networks: new Map() };
    windows.set(action, bucket);
  }
  const tag = limitTag(runtime, networkOf(runtime.clientAddress));
  const count = bucket.networks.get(tag) ?? 0;
  const maximum = limits[action];
  if (bucket.total >= maximum * 20 || count >= maximum) {
    throw new CheckoutError("busy", { retryAfter: 60 - (Math.floor(now / 1000) % 60) });
  }
  bucket.total++;
  bucket.networks.set(tag, count + 1);
}
