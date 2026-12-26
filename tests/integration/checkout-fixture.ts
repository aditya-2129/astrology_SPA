/** A seeded store and a browser-like client for guest orders. Made-up details only. */
import { createFieldCipher, createFixedClock } from "@arthaveda/core";
import {
  createCheckoutRuntime,
  handleCheckout,
  type CheckoutRouteName,
  type SubmitBody,
} from "@arthaveda/checkout";
import type { MemoryRowStore, Row, RowOperation, RowStore } from "@arthaveda/database";
import { NOW, fixture } from "./config-fixture.ts";
import { publishNotices } from "./notices-fixture.ts";
import { filesOf } from "./pdf-fixture.ts";

export const ORIGIN = "http://127.0.0.1:3187";
export const PRODUCT = "syn-dhan-yog";
/** Fixture values. The numbers are never contacted. */
export const KNOWN_NUMBER = "9000000001";
export const OTHER_NUMBER = "9000000002";

/** From the town list. The person is made up. */
export const MUMBAI = "1275339";

export const PERSONAL_TABLES = ["customers", "birth_profiles", "consents"] as const;

/** Writes down every database step, without values that differ by chance. */
export function recording(store: RowStore) {
  const steps: string[] = [];
  const shape = (op: RowOperation) =>
    `${op.kind} ${op.table} ${"data" in op ? Object.keys(op.data).sort().join(",") : op.column}`;
  const wrapped: RowStore = {
    get: (table, rowId) => {
      steps.push(`get ${table}`);
      return store.get(table, rowId);
    },
    list: (table, query) => {
      steps.push(`list ${table} ${(query.filters ?? []).map((f) => f.field).join(",")}`);
      return store.list(table, query);
    },
    commit: (operations) => {
      steps.push(`commit ${operations.map(shape).join(" | ")}`);
      return store.commit(operations);
    },
  };
  return { steps, store: wrapped };
}

export async function checkoutFixture(
  options: {
    store?: Parameters<typeof fixture>[0];
    wrap?: (store: MemoryRowStore) => RowStore;
    /** False: a website from before the pages, where nobody can order. */
    notices?: boolean;
  } = {},
) {
  const base = await fixture({ forSale: true, ...options.store });
  if (options.notices !== false && options.store?.publishSeed !== false)
    await publishNotices(base.store);
  const clock = createFixedClock(NOW);
  const logs: string[] = [];
  const keys = {
    cipher: createFieldCipher(new Map([[1, Buffer.alloc(32, 1)]])),
    lookupKey: Buffer.alloc(32, 2),
  };
  const runtimeFor = (over: { address?: string; store?: RowStore } = {}) =>
    createCheckoutRuntime({
      mode: "simulated",
      fixtureStart: true,
      store: over.store ?? options.wrap?.(base.store) ?? base.store,
      keys,
      files: filesOf(base.store),
      guestSecret: Buffer.alloc(32, 3),
      origin: ORIGIN,
      clientAddress: over.address ?? "203.0.113.7",
      clock,
      logger: { write: (entry) => void logs.push(JSON.stringify(entry)) },
    });
  const rows = (table: string): Row[] => Object.values(base.store.snapshot().tables[table] ?? {});
  return { ...base, clock, logs, keys, runtime: runtimeFor(), runtimeFor, rows };
}
export type CheckoutFixture = Awaited<ReturnType<typeof checkoutFixture>>;

export interface Answer {
  readonly status: number;
  readonly code: string | undefined;
  readonly data: any; // eslint-disable-line @typescript-eslint/no-explicit-any
  readonly body: Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
  readonly headers: Headers;
}

export interface CallOptions {
  readonly body?: unknown;
  readonly raw?: string;
  readonly headers?: Record<string, string | null>;
}

export const details = (over: Partial<SubmitBody> = {}): Omit<SubmitBody, "ref"> => ({
  language: "en",
  noticeVersion: "order-notice.v1",
  priceMinor: null,
  buyer: { name: "Madeup Buyer", phone: KNOWN_NUMBER },
  subject: {
    relation: "self",
    birthDate: "1990-01-02",
    timePrecision: "exact",
    birthTime: "03:04",
    placeId: MUMBAI,
  },
  choices: { data_processing: true, delivery_whatsapp: false, profile_saving: false },
  ...over,
});

export class Shopper {
  readonly cookies = new Map<string, string>();
  runtime: CheckoutFixture["runtime"];

  constructor(fixture: CheckoutFixture, runtime = fixture.runtime) {
    this.runtime = runtime;
  }

  request(route: CheckoutRouteName, ref = "", options: CallOptions = {}): Request {
    const [method, pattern] = route.split(" ") as [string, string];
    const headers = new Headers({ host: "127.0.0.1:3187" });
    if (method !== "GET") {
      headers.set("origin", ORIGIN);
      headers.set("sec-fetch-site", "same-origin");
      headers.set("content-type", "application/json");
      headers.set("x-arthaveda-order", "1");
    }
    const cookie = [...this.cookies].map(([name, value]) => `${name}=${value}`).join("; ");
    if (cookie) headers.set("cookie", cookie);
    for (const [name, value] of Object.entries(options.headers ?? {})) {
      if (value === null) headers.delete(name);
      else headers.set(name, value);
    }
    const body = options.raw ?? (method === "GET" ? undefined : JSON.stringify(options.body ?? {}));
    return new Request(`${ORIGIN}/api/${pattern.replace("[ref]", ref)}`, {
      method,
      headers,
      ...(body === undefined ? {} : { body }),
    });
  }

  async call(route: CheckoutRouteName, ref = "", options: CallOptions = {}): Promise<Answer> {
    const response = await handleCheckout(route, this.request(route, ref, options), {
      runtime: this.runtime,
    });
    for (const header of response.headers.getSetCookie()) {
      const [pair] = header.split(";") as [string];
      const at = pair.indexOf("=");
      if (pair.slice(at + 1)) this.cookies.set(pair.slice(0, at), pair.slice(at + 1));
      else this.cookies.delete(pair.slice(0, at));
    }
    const body = (await response.json()) as Record<string, unknown>;
    return {
      status: response.status,
      code: body.code as string | undefined,
      data: body.data,
      body,
      headers: response.headers,
    };
  }

  start(product = PRODUCT) {
    return this.call("POST checkout/start", "", { body: { product } });
  }
  submit(ref: string, over: Partial<SubmitBody> = {}) {
    return this.call("POST checkout/submit", "", { body: { ref, ...details(over) } });
  }
  view(ref: string) {
    return this.call("GET orders/[ref]", ref);
  }

  /** A complete order. Returns its reference. */
  async order(over: Partial<SubmitBody> = {}): Promise<string> {
    const { ref } = (await this.start()).data as { ref: string };
    const placed = await this.submit(ref, over);
    if (placed.code) throw new Error(`order refused: ${placed.code}`);
    return ref;
  }
}
