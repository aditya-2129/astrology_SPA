/**
 * The parts of checkout-hosted.ts, kept apart so tests can run them. Not product code.
 *
 * Orders are placed through the real endpoints' code against the given store, dated far ahead so
 * no deployed Function ever picks up their jobs. Every row made here is written down first and
 * removed at the end. Results hold codes and counts only, never a value or a provider's message.
 */
import { randomBytes } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import {
  createFieldCipher,
  createFixedClock,
  isAppError,
  isStoreError,
  type Clock,
} from "@arthaveda/core";
import {
  createCheckoutRuntime,
  handleCheckout,
  myOrderPage,
  orderFormPage,
  resolveCheckoutRuntime,
  type CheckoutRouteName,
  type CheckoutRuntime,
} from "@arthaveda/checkout";
import {
  MAX_QUERY_LIMIT,
  createJobsRepository,
  runRetention,
  scopedStore,
  type Row,
  type RowData,
  type RowFilter,
  type RowStore,
  type TableId,
} from "@arthaveda/database";

export const PRODUCT = "syn-dhan-yog";
export const PERSONAL_TABLES = ["customers", "birth_profiles", "consents"] as const;
const ORIGIN = "https://checkout.arthaveda.invalid";
const DAY = 86_400;
const RACES = 5;
const HEAD_START_MS = 1_000;

/** Far from real work and from the dates other hosted checks use. */
export const CHECK_NOW = "2090-06-01T00:00:00.000Z";
const FROM = "2090-01-01T00:00:00.000Z";
/** Only rows of these tables are ever removed. Audit entries stay. */
export const REMOVABLE: readonly TableId[] = [
  "access_tokens",
  "consents",
  "birth_profiles",
  "customers",
  "jobs",
  "orders",
  "usage_counters",
  "signin_challenges",
  "customer_access",
  "account_orders",
  "astrology_endpoints",
  "calculation_plans",
  "calculation_cache",
  "provider_usage",
  "interpretation_rules",
  "knowledge_library",
  "form_definitions",
  "report_definitions",
  "pdf_templates",
  "reports",
  "report_reviews",
];
/** Of the settings, only the private rows of content: releases, activations, guards. */
const isRemovable = ({ table, rowId }: MadeRow) =>
  table === "settings" ? rowId.startsWith("cnt_") : REMOVABLE.includes(table);

export interface MadeRow {
  readonly table: TableId;
  readonly rowId: string;
}

/** Calls made without any key. Each one must be refused. */
export interface OutsiderProbe {
  getRow(table: string, rowId: string): Promise<unknown>;
  listRows(table: string): Promise<unknown>;
  createRow(table: string, rowId: string, data: RowData): Promise<unknown>;
}

export interface CheckResult {
  readonly id: string;
  readonly what: string;
  readonly ok: boolean;
  readonly reason?: string;
}

export interface CheckInput {
  readonly rows: RowStore;
  readonly outsider: OutsiderProbe;
  /** Told of every new row before it is saved, so an interrupted run can still be cleaned up. */
  readonly onRow: (row: MadeRow) => void;
  readonly headStartMs?: number;
  /** Set for a hosted run: also builds the store the way the website does. */
  readonly site?: { readonly endpoint: string; readonly projectId: string; readonly key: string };
}

export class Failed extends Error {}
export function expect(condition: unknown, reason: string): asserts condition {
  if (!condition) throw new Failed(reason);
}

/** Notes new rows, counts use, and keeps codes of errors that product code turns into answers. */
export function observed(rows: RowStore, onRow: CheckInput["onRow"]) {
  const made = new Map<string, MadeRow>();
  const use = { reads: 0, writes: 0 };
  const errors: string[] = [];
  const note = (error: unknown): never => {
    if (isStoreError(error)) {
      const type = (error as { providerType?: unknown }).providerType;
      errors.push(`${error.code}${typeof type === "string" ? `/${type}` : ""}`);
    }
    throw error;
  };
  const store: RowStore = {
    async get(table, rowId) {
      use.reads += 1;
      return rows.get(table, rowId).catch(note);
    },
    async list(table, query) {
      const found = await rows.list(table, query).catch(note);
      use.reads += Math.max(1, found.length);
      return found;
    },
    async commit(operations) {
      for (const op of operations) {
        const row = { table: op.table, rowId: op.rowId };
        if (op.kind !== "create" || !isRemovable(row)) continue;
        if (!made.has(`${op.table}/${op.rowId}`)) onRow(row);
        made.set(`${op.table}/${op.rowId}`, row);
      }
      use.writes += operations.length;
      return rows.commit(operations).catch(note);
    },
  };
  const idsOf = (table: TableId) =>
    [...made.values()].filter((row) => row.table === table).map((row) => row.rowId);
  return { store, use, errors, idsOf, isMine: (t: TableId, id: string) => made.has(`${t}/${id}`) };
}

/**
 * The clean-up and the worker look through whole tables. Here they may see only this run's rows,
 * so nothing that was in the project before can be changed.
 */
export function onlyMine(
  store: RowStore,
  isMine: (table: TableId, rowId: string) => boolean,
): RowStore {
  const dateOf: Partial<Record<TableId, string>> = {
    orders: "placedAt",
    jobs: "nextActionAt",
    customers: "retainUntil",
  };
  return {
    ...store,
    async list(table, query) {
      const field = dateOf[table];
      const later: RowFilter[] = field ? [{ field, op: "gte", value: FROM }] : [];
      const byOwner = query.filters?.some(
        (f) => f.op === "eq" && /^(order|customer)Id$/.test(f.field),
      );
      const filters = [...(query.filters ?? []), ...(byOwner ? [] : later)];
      // Rows of the checks beside this one must not take the few places that were asked for.
      const rows = await store.list(table, { ...query, filters, limit: MAX_QUERY_LIMIT });
      return rows.filter((r) => isMine(table, r.$id)).slice(0, query.limit);
    },
  };
}

export interface Answer {
  readonly status: number;
  readonly code?: string;
  readonly data?: Record<string, unknown>;
}

/** One browser with its own cookies. */
export class Browser {
  readonly cookies = new Map<string, string>();
  readonly runtime: CheckoutRuntime;
  constructor(runtime: CheckoutRuntime) {
    this.runtime = runtime;
  }
  headers(): Headers {
    return new Headers({
      cookie: [...this.cookies].map(([name, value]) => `${name}=${value}`).join("; "),
    });
  }
  async call(route: CheckoutRouteName, ref = "", body: unknown = {}): Promise<Answer> {
    const [method, path] = route.split(" ") as [string, string];
    const headers = this.headers();
    if (method !== "GET") {
      headers.set("origin", ORIGIN);
      headers.set("sec-fetch-site", "same-origin");
      headers.set("content-type", "application/json");
      headers.set("x-arthaveda-order", "1");
    }
    const request = new Request(`${ORIGIN}/api/${path.replace("[ref]", ref)}`, {
      method,
      headers,
      ...(method === "GET" ? {} : { body: JSON.stringify(body) }),
    });
    const response = await handleCheckout(route, request, { runtime: this.runtime });
    for (const header of response.headers.getSetCookie()) {
      const pair = header.split(";")[0]!;
      const at = pair.indexOf("=");
      if (pair.slice(at + 1)) this.cookies.set(pair.slice(0, at), pair.slice(at + 1));
      else this.cookies.delete(pair.slice(0, at));
    }
    return { status: response.status, ...((await response.json()) as object) };
  }
  private readonly offers = new Map<string, string>();
  async start(): Promise<string> {
    const page = await orderFormPage(new Headers(), PRODUCT, this.runtime);
    expect(page.ok, "offer_unavailable");
    const offer = page.data.fingerprints.en!;
    const answer = await this.call("POST checkout/start", "", {
      product: PRODUCT,
      language: "en",
      noticeLanguage: "en",
      offer,
    });
    expect(typeof answer.data?.ref === "string", `start_refused:${answer.code}`);
    this.offers.set(answer.data.ref as string, offer);
    return answer.data.ref as string;
  }
  submit(ref: string, person: Person) {
    return this.call("POST checkout/submit", "", {
      ref,
      ...person.body,
      offer: this.offers.get(ref),
    });
  }
}

interface Person {
  /** Values that must never be readable in the database. */
  readonly secrets: readonly string[];
  readonly body: Record<string, unknown>;
}

export function madeUpPerson(tag: string): Person {
  const name = `Madeup Buyer ${tag}`;
  const phone = "9000000001";
  return {
    secrets: [name, phone, "1990-01-02", "Mumbai", "Asia/Kolkata"],
    body: {
      language: "en",
      noticeVersion: "order-notice.v1",
      priceMinor: null,
      buyer: { name, phone },
      subject: {
        relation: "self",
        birthDate: "1990-01-02",
        timePrecision: "exact",
        birthTime: "03:04",
        // Mumbai
        placeId: "1275339",
      },
      choices: { data_processing: true, delivery_whatsapp: false, profile_saving: false },
    },
  };
}

type Outcome = "allowed" | "refused" | "hidden" | "other";
export async function outcomeOf(action: () => Promise<unknown>): Promise<Outcome> {
  try {
    await action();
    return "allowed";
  } catch (error) {
    const { code, type } = (error ?? {}) as { code?: unknown; type?: unknown };
    if (code === 401 || code === 403) return "refused";
    return code === 404 && type === "row_not_found" ? "hidden" : "other";
  }
}

export const reasonOf = (error: unknown): string => {
  if (error instanceof Failed) return error.message;
  if (isStoreError(error) || isAppError(error)) return `error:${error.code}`;
  return "unexpected_error";
};

/** Read only and needs no new table. Null means an order can be placed. */
export async function orderingProblem(rows: RowStore): Promise<string | null> {
  const page = await orderFormPage(
    new Headers(),
    PRODUCT,
    runtimeOn(rows, createFixedClock(CHECK_NOW)),
  );
  return page.ok ? null : page.code;
}

export const newKeys = () => ({
  data: randomBytes(32),
  lookup: randomBytes(32),
  guest: randomBytes(32),
});

export function runtimeOn(
  store: RowStore,
  clock: Clock,
  keys = newKeys(),
  clientAddress = "203.0.113.7",
): CheckoutRuntime {
  return createCheckoutRuntime({
    mode: "appwrite",
    store,
    keys: { cipher: createFieldCipher(new Map([[1, keys.data]])), lookupKey: keys.lookup },
    guestSecret: keys.guest,
    origin: ORIGIN,
    clientAddress,
    clock,
    logger: { write: () => undefined },
  });
}

export async function runCheckoutChecks(input: CheckInput) {
  const seen = observed(input.rows, input.onRow);
  const { store, use, idsOf } = seen;
  const clock = createFixedClock(CHECK_NOW);
  const keys = newKeys();
  const mine = onlyMine(store, seen.isMine);
  const results: CheckResult[] = [];
  const measured: Record<string, number> = {};
  const tag = randomBytes(4).toString("hex");
  let browsers = 0;
  const browser = () => {
    browsers += 1;
    return new Browser(runtimeOn(store, clock, keys, `203.0.113.${browsers}`));
  };
  const person = () => madeUpPerson(`${tag}-${browsers}`);
  /** A read made only to look at the result. A dropped connection says nothing about it. */
  const look = async (table: TableId, id: string): Promise<Row | null> => {
    for (let attempt = 1; ; attempt += 1) {
      try {
        return await input.rows.get(table, id);
      } catch (error) {
        if (attempt === 4) throw error;
        await sleep(attempt * 500);
      }
    }
  };
  const rowsOf = async (table: TableId) => {
    const found: Row[] = [];
    const ids = idsOf(table);
    for (let at = 0; at < ids.length; at += 5) {
      const some = await Promise.all(ids.slice(at, at + 5).map((id) => look(table, id)));
      found.push(...some.filter((row): row is Row => row !== null));
    }
    return found;
  };

  async function check(id: string, what: string, run: () => Promise<void>) {
    seen.errors.length = 0;
    try {
      await run();
      results.push({ id, what, ok: true });
    } catch (error) {
      const codes = [...new Set(seen.errors)].join(",");
      const reason = `${reasonOf(error)}${codes ? ` [${codes}]` : ""}`;
      results.push({ id, what, ok: false, reason });
    }
  }

  const first = { browser: browser(), ref: "", person: person() };
  await check("K1", "One order is saved with all its records in one step", async () => {
    const before = { ...use };
    first.ref = await first.browser.start();
    const placed = await first.browser.submit(first.ref, first.person);
    measured.readsPerOrder = use.reads - before.reads;
    measured.writesPerOrder = use.writes - before.writes;
    expect(placed.status === 200, `order_refused:${placed.code}`);
    for (const table of [
      "orders",
      "jobs",
      "customers",
      "birth_profiles",
      "access_tokens",
    ] as const) {
      expect((await rowsOf(table)).length === 1, `rows:${table}`);
    }
    expect((await rowsOf("consents")).length > 0, "rows:consents");
  });

  await check(
    "K2",
    "Names, number, birth date and place cannot be read in the database",
    async () => {
      const saved = JSON.stringify(
        await Promise.all([...PERSONAL_TABLES, "orders" as const, "jobs" as const].map(rowsOf)),
      );
      expect(saved.length > 100, "nothing_saved");
      for (const [n, value] of first.person.secrets.entries()) {
        expect(!saved.includes(value), `readable:${n}`);
      }
    },
  );

  await check("K3", "Only the browser that ordered can open the order", async () => {
    expect((await first.browser.call("GET orders/[ref]", first.ref)).status === 200, "own_refused");
    const other = await browser().call("GET orders/[ref]", first.ref);
    expect(other.code === "order_unavailable", `other:${other.status}`);
  });

  await check("K4", "Strangers without a key are refused on the new tables", async () => {
    for (const table of PERSONAL_TABLES) {
      const rowId = idsOf(table)[0];
      const row = rowId ? await look(table, rowId) : null;
      expect(rowId && row, `fixture_missing:${table}`);
      const read = await outcomeOf(() => input.outsider.getRow(table, rowId));
      expect(read === "refused" || read === "hidden", `read:${table}:${read}`);
      const list = await outcomeOf(() => input.outsider.listRows(table));
      expect(list === "refused", `list:${table}:${list}`);
      // Complete, because Appwrite looks at the contents before it looks at the permission. If it
      // were ever accepted, the row is noted and removed like the others.
      const id = `chk_${randomBytes(12).toString("hex")}`;
      const data = Object.fromEntries(
        Object.entries(row).filter(([name]) => !name.startsWith("$")),
      );
      input.onRow({ table, rowId: id });
      const create = await outcomeOf(() => input.outsider.createRow(table, id, data));
      expect(create === "refused", `create:${table}:${create}`);
    }
  });

  await check("K5", "Two identical orders at the same moment give one order", async () => {
    for (let round = 1; round <= 3; round += 1) {
      const before = (await rowsOf("orders")).length;
      const customers = (await rowsOf("customers")).length;
      const b = browser();
      const p = person();
      const ref = await b.start();
      const both = await Promise.all([b.submit(ref, p), b.submit(ref, p)]);
      const good = both.filter((a) => a.status === 200);
      expect(good.length > 0, `both_refused:${both.map((a) => a.code).join("+")}`);
      expect((await rowsOf("orders")).length === before + 1, `orders:round_${round}`);
      expect((await rowsOf("customers")).length === customers + 1, `customers:round_${round}`);
      measured.identicalAnswered = (measured.identicalAnswered ?? 0) + good.length;
      const again = await b.submit(ref, p);
      expect(again.status === 200, `repeat_refused:${again.code}`);
      expect((await rowsOf("orders")).length === before + 1, `repeat_added:round_${round}`);
    }
  });

  await check("K6", "Different people can order at the same moment", async () => {
    const people = await Promise.all(
      Array.from({ length: 4 }, async () => {
        const b = browser();
        const p = person();
        return { b, p, ref: await b.start() };
      }),
    );
    const answers = await Promise.all(people.map(({ b, p, ref }) => b.submit(ref, p)));
    const accepted = answers.filter((a) => a.status === 200).length;
    measured.togetherAcceptedOfFour = accepted;
    const other = answers.find((a) => a.status !== 200 && a.code !== "busy");
    expect(!other, `refused:${other?.code}`);
    // "Busy" is an honest answer: the person presses the button again.
    for (const [n, { b, p, ref }] of people.entries()) {
      if (answers[n]!.status === 200) continue;
      const again = await b.submit(ref, p);
      expect(again.status === 200, `retry_refused:${again.code}`);
    }
  });

  await check("K7", "Cancelling empties the details for good", async () => {
    const b = browser();
    const ref = await b.start();
    const known = new Set(idsOf("customers"));
    const profiles = new Set(idsOf("birth_profiles"));
    expect((await b.submit(ref, person())).status === 200, "order_refused");
    const cancelled = await b.call("POST orders/[ref]/cancel", ref, { confirm: true });
    expect(cancelled.status === 200, `cancel_refused:${cancelled.code}`);
    const customerId = idsOf("customers").find((id) => !known.has(id))!;
    const profileId = idsOf("birth_profiles").find((id) => !profiles.has(id))!;
    expectEmpty(await look("customers", customerId));
    expectEmpty(await look("birth_profiles", profileId));
  });

  await check(
    "K8",
    "Cancelling and starting work at the same moment: exactly one wins",
    async () => {
      for (let round = 1; round <= RACES; round += 1) {
        const b = browser();
        const ref = await b.start();
        const known = new Set(idsOf("jobs"));
        expect((await b.submit(ref, person())).status === 200, "order_refused");
        const jobId = idsOf("jobs").find((id) => !known.has(id))!;
        const oneJob = onlyMine(store, (table, id) => (table === "jobs" ? id === jobId : true));
        const worker = createJobsRepository({ store: oneJob, clock });
        const [claimed, cancelled] = await Promise.all([
          // Later each time, so that over the rounds each side gets to win.
          sleep((round - 1) * (input.headStartMs ?? HEAD_START_MS)).then(() =>
            worker.claimNext({
              queue: "report",
              allowedKinds: ["synthetic_report"],
              leaseOwner: "hosted-check",
              leaseSeconds: 60,
            }),
          ),
          b.call("POST orders/[ref]/cancel", ref, { confirm: true }),
        ]);
        const winners = Number(claimed !== null) + Number(cancelled.status === 200);
        expect(winners === 1, `winners_${winners}:round_${round}:${cancelled.code ?? "cancelled"}`);
        measured.cancelWins = (measured.cancelWins ?? 0) + Number(cancelled.status === 200);
        const honest = cancelled.status === 200 || cancelled.code === "too_late";
        expect(honest, `cancel:${cancelled.code}:round_${round}`);
        const job = await look("jobs", jobId);
        expect(job?.status === (claimed ? "leased" : "cancelled"), `job:round_${round}`);
      }
    },
  );

  if (input.site) {
    const site = input.site;
    await check("K9", "The website's own hosted settings open the form and the order", async () => {
      const env = {
        ARTHAVEDA_CHECKOUT: "appwrite",
        ARTHAVEDA_DATA_KEY_V1: keys.data.toString("base64"),
        ARTHAVEDA_LOOKUP_KEY: keys.lookup.toString("base64"),
        ARTHAVEDA_GUEST_SECRET: keys.guest.toString("base64"),
        ARTHAVEDA_CHECKOUT_ORIGIN: ORIGIN,
        APPWRITE_SITE_API_ENDPOINT: site.endpoint,
        APPWRITE_SITE_PROJECT_ID: site.projectId,
      };
      const headers = first.browser.headers();
      headers.set("x-appwrite-key", site.key);
      const runtime = await resolveCheckoutRuntime(env, headers, { write: () => undefined });
      expect(runtime, "settings_refused");
      const form = await orderFormPage(headers, PRODUCT, runtime);
      expect(form.ok, `form:${form.ok ? "" : form.code}`);
      const order = await myOrderPage(headers, first.ref, runtime);
      expect(order.ok, `order:${order.ok ? "" : order.code}`);
    });
  }

  await check("K10", "The dated clean-up closes, empties and separates old orders", async () => {
    const cleanUp = () =>
      runRetention(
        { store: scopedStore(mine, "retention"), clock },
        { apply: true, requestId: `cli_${tag}` },
      );
    const open = (await rowsOf("orders")).filter((o) => o.status !== "cancelled").length;
    const total = idsOf("orders").length;
    expect(open > 0, "nothing_to_clean");
    clock.advanceSeconds(31 * DAY);
    const closed = await cleanUp();
    expect(closed.closed === open && closed.erased === 0, `closed_${closed.closed}_of_${open}`);
    clock.advanceSeconds(180 * DAY);
    const erased = await cleanUp();
    expect(erased.erased === open, `erased_${erased.erased}_of_${open}`);
    for (const row of [...(await rowsOf("customers")), ...(await rowsOf("birth_profiles"))]) {
      expectEmpty(row);
    }
    clock.advanceSeconds(366 * DAY);
    const separated = await cleanUp();
    expect(separated.unlinked === total, `unlinked_${separated.unlinked}_of_${total}`);
  });

  measured.reads = use.reads;
  measured.writes = use.writes;
  return { results, measured };
}

const SENSITIVE = [
  "displayNameSealed",
  "phoneSealed",
  "phoneLookup",
  "emailSealed",
  "subjectSealed",
  "placeSealed",
  "inputHash",
  "retainUntil",
];
function expectEmpty(row: Row | null): void {
  expect(row, "row_missing");
  for (const name of SENSITIVE) expect((row[name] ?? null) === null, `not_empty:${name}`);
}

/** Removes exactly the noted rows. A row that is already gone counts as removed. */
export async function removeRows(
  made: readonly MadeRow[],
  remove: (row: MadeRow) => Promise<unknown>,
): Promise<{ removed: number; left: MadeRow[] }> {
  const left: MadeRow[] = [];
  let removed = 0;
  const removeOne = async (row: MadeRow) => {
    try {
      if (!isRemovable(row)) throw new Failed("not_removable");
      await remove(row);
      removed += 1;
    } catch (error) {
      if ((error as { code?: unknown } | null)?.code === 404) removed += 1;
      else left.push(row);
    }
  };
  for (let at = 0; at < made.length; at += 5) {
    await Promise.all(made.slice(at, at + 5).map(removeOne));
  }
  return { removed, left };
}

/** Everything the plan may create. Anything else in it stops the run. */
export const isNewTable = (resourceKey: string) =>
  /^(table|column|index):(customers|birth_profiles|consents)(\.|$)/.test(resourceKey);
