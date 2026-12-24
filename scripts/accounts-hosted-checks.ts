/**
 * The parts of accounts-hosted.ts, kept apart so tests can run them. Not product code.
 *
 * Made-up customers sign in through the real endpoints' code, with messages signed by this run's
 * own throw-away key. Everything is dated far ahead. Results hold codes and counts only.
 */
import { randomBytes } from "node:crypto";
import { createFixedClock } from "@arthaveda/core";
import {
  handleAccount,
  handleWhatsApp,
  resolveAccountRuntime,
  signInPage,
  type AccountRouteName,
  type AccountRuntime,
} from "@arthaveda/accounts";
import {
  messageCall,
  signBody,
  simulatedAccounts,
  type SimulatedMessage,
} from "@arthaveda/accounts/simulated-whatsapp";
import { runAccountRetention, scopedStore, type Row, type TableId } from "@arthaveda/database";
import {
  Browser,
  PRODUCT,
  expect,
  madeUpPerson,
  newKeys,
  observed,
  onlyMine,
  outcomeOf,
  reasonOf,
  runtimeOn,
  type Answer,
  type CheckInput,
  type CheckResult,
} from "./checkout-hosted-checks.ts";

export const ACCOUNT_TABLES = ["signin_challenges", "customer_access", "account_orders"] as const;
/** Everything the plan may create. Anything else in it stops the run. */
export const isAccountTable = (resourceKey: string) =>
  /^(table|column|index):(signin_challenges|customer_access|account_orders)(\.|$)/.test(
    resourceKey,
  );

/** Not the date of any other hosted check. */
export const ACCOUNTS_NOW = "2090-09-01T00:00:00.000Z";
const NUMBER = "9000000001";
const OTHER = "9000000002";
const ORIGIN = "https://checkout.arthaveda.invalid";
const HOUR = 3_600;
const DAY = 24 * HOUR;
const RACES = 3;

class Customer extends Browser {
  readonly accounts: AccountRuntime;
  text = "";
  constructor(accounts: AccountRuntime) {
    super(accounts.checkout);
    this.accounts = accounts;
  }
  /** Another browser with the same cookies. */
  twin(): Customer {
    const copy = new Customer(this.accounts);
    copy.text = this.text;
    for (const [name, value] of this.cookies) copy.cookies.set(name, value);
    return copy;
  }
  async on(route: AccountRouteName, body: unknown = {}, ref = ""): Promise<Answer> {
    const [method, path] = route.split(" ") as [string, string];
    const headers = this.headers();
    if (method !== "GET") {
      headers.set("origin", ORIGIN);
      headers.set("sec-fetch-site", "same-origin");
      headers.set("content-type", "application/json");
      headers.set("x-arthaveda-account", "1");
    }
    const request = new Request(`${ORIGIN}/api/${path.replace("[ref]", ref)}`, {
      method,
      headers,
      ...(method === "GET" ? {} : { body: JSON.stringify(body) }),
    });
    const response = await handleAccount(route, request, { runtime: this.accounts });
    for (const header of response.headers.getSetCookie()) {
      const pair = header.split(";")[0]!;
      const at = pair.indexOf("=");
      if (pair.slice(at + 1)) this.cookies.set(pair.slice(0, at), pair.slice(at + 1));
      else this.cookies.delete(pair.slice(0, at));
    }
    return { status: response.status, ...((await response.json()) as object) };
  }
  async begin(phone = NUMBER): Promise<string> {
    const answer = await this.on("POST signin/start", { phone });
    expect(typeof answer.data?.message === "string", `start_refused:${answer.code}`);
    this.text = answer.data.message as string;
    return this.text;
  }
  async state(): Promise<string> {
    const { data, code } = await this.on("GET signin/status");
    return String(data?.reason ?? data?.state ?? code);
  }
  create() {
    return this.on("POST signin/finish", {
      choice: "new",
      noticeVersion: "account-notice.v1",
      agree: true,
    });
  }
  recover(code: string) {
    return this.on("POST signin/recover", { code });
  }
}

export async function runAccountChecks(input: CheckInput) {
  const seen = observed(input.rows, input.onRow);
  const { store, use, idsOf } = seen;
  const clock = createFixedClock(ACCOUNTS_NOW);
  const keys = newKeys();
  const own = simulatedAccounts(randomBytes(24).toString("hex"));
  const results: CheckResult[] = [];
  const measured: Record<string, number> = {};
  const tag = randomBytes(4).toString("hex");
  let customers = 0;
  const customer = () => {
    customers += 1;
    const address = `198.51.100.${customers}`;
    return new Customer({ checkout: runtimeOn(store, clock, keys, address), ...own });
  };
  const rowsOf = async (table: TableId) => {
    const found: Row[] = [];
    const ids = idsOf(table);
    for (let at = 0; at < ids.length; at += 5) {
      const some = ids.slice(at, at + 5).map((id) => input.rows.get(table, id));
      found.push(...(await Promise.all(some)).filter((row): row is Row => row !== null));
    }
    return found;
  };
  const accounts = async () => (await rowsOf("customers")).filter((r) => r.status === "verified");

  const deliver = async (body: string, secret = own.whatsapp.appSecret) => {
    const request = new Request(`${ORIGIN}/api/webhooks/whatsapp`, {
      method: "POST",
      headers: { "x-hub-signature-256": signBody(secret, body) },
      body,
    });
    return (await handleWhatsApp(request, { runtime: customer().accounts })).status;
  };
  const message = (text: string, over: Partial<SimulatedMessage> = {}) =>
    JSON.stringify(
      messageCall(own.whatsapp, [{ text, from: `91${NUMBER}`, at: clock.nowMs(), ...over }]),
    );
  const verified = async (phone = NUMBER, c = customer()) => {
    await c.begin(phone);
    const status = await deliver(message(c.text, { from: `91${phone}` }));
    expect(status === 200, `webhook:${status}`);
    return c;
  };
  const join = async (phone = NUMBER) => {
    const c = await verified(phone);
    const answer = await c.create();
    expect(answer.data?.next === "recovery_code", `create_refused:${answer.code}`);
    return { c, code: String(answer.data.code) };
  };
  const signedIn = async (c: Customer) => (await c.on("GET account")).status === 200;
  const order = async (c: Customer) => {
    const started = await c.call("POST checkout/start", "", { product: PRODUCT });
    const ref = String(started.data?.ref);
    const placed = await c.submit(ref, madeUpPerson(tag));
    expect(placed.status === 200, `order_refused:${placed.code ?? started.code}`);
    return ref;
  };

  async function check(id: string, what: string, run: () => Promise<void>) {
    seen.errors.length = 0;
    // Keeps the limit for everyone out of the way. The limit itself is tested locally.
    clock.advanceSeconds(2 * HOUR);
    try {
      await run();
      results.push({ id, what, ok: true });
    } catch (error) {
      const codes = [...new Set(seen.errors)].join(",");
      results.push({
        id,
        what,
        ok: false,
        reason: `${reasonOf(error)}${codes ? ` [${codes}]` : ""}`,
      });
    }
  }

  await check(
    "H1",
    "A signed message opens one account, and nothing readable is saved",
    async () => {
      const before = { ...use };
      const { c, code } = await join();
      measured.readsPerNewAccount = use.reads - before.reads;
      measured.writesPerNewAccount = use.writes - before.writes;
      expect(await signedIn(c), "not_signed_in");
      expect((await accounts()).length === 1, "accounts");
      const ref = await order(c);
      const linked = await c.on("POST account/orders/[ref]/link", {}, ref);
      expect(linked.status === 200, `link_refused:${linked.code}`);
      const saved = JSON.stringify(
        await Promise.all([...ACCOUNT_TABLES, "customers" as const].map(rowsOf)),
      );
      const typed = /([A-Z2-9]{4}-){2}[A-Z2-9]{4}/.exec(c.text)![0];
      for (const [n, value] of [NUMBER, code, typed].entries()) {
        expect(!saved.includes(value), `readable:${n}`);
      }
    },
  );

  await check("H2", "Strangers without a key are refused on the new tables", async () => {
    for (const table of ACCOUNT_TABLES) {
      const rowId = idsOf(table)[0];
      const row = rowId ? await input.rows.get(table, rowId) : null;
      expect(rowId && row, `fixture_missing:${table}`);
      const read = await outcomeOf(() => input.outsider.getRow(table, rowId));
      expect(read === "refused" || read === "hidden", `read:${table}:${read}`);
      const list = await outcomeOf(() => input.outsider.listRows(table));
      expect(list === "refused", `list:${table}:${list}`);
      // Noted first, so it would be removed if it were ever accepted.
      const id = `chk_${randomBytes(12).toString("hex")}`;
      const data = Object.fromEntries(Object.entries(row).filter(([n]) => !n.startsWith("$")));
      input.onRow({ table, rowId: id });
      const create = await outcomeOf(() => input.outsider.createRow(table, id, data));
      expect(create === "refused", `create:${table}:${create}`);
    }
  });

  await check("H3", "Wrong sender, forwarded, forged, late and repeated messages", async () => {
    const c = customer();
    for (const [over, state] of [
      [{ from: `91${OTHER}` }, "other_number"],
      [{ from: null }, "no_number"],
      [{ forwarded: "forwarded" }, "forwarded"],
      [{ at: clock.nowMs() - 2 * 60_000 }, "waiting"],
    ] as const) {
      await c.begin();
      expect((await deliver(message(c.text, over))) === 200, "webhook");
      const now = await c.state();
      expect(now === state, `${state}:${now}`);
    }
    const body = message(c.text);
    expect((await deliver(body, "another-key")) === 401, "forged_accepted");
    expect((await c.state()) === "waiting", "forged_worked");
    await deliver(body);
    await deliver(body);
    expect((await c.state()) === "verified", "not_verified");
    const other = customer();
    expect((await other.create()).code === "signin_ended", "other_browser");
  });

  await check("H4", "Finishing at the same moment opens one account and one session", async () => {
    for (let round = 1; round <= RACES; round += 1) {
      const before = (await accounts()).length;
      const c = await verified();
      const answers = await Promise.all([c.twin().create(), c.twin().create(), c.twin().create()]);
      const good = answers.filter((a) => a.status === 200);
      expect(good.length > 0, `all_refused:${answers.map((a) => a.code).join("+")}`);
      expect(new Set(good.map((a) => a.data!.code)).size === 1, "different_codes");
      expect((await accounts()).length === before + 1, `accounts:round_${round}`);
      measured.sameMomentAnswered = (measured.sameMomentAnswered ?? 0) + good.length;
    }
  });

  await check("H5", "A recovery code works once, also at the same moment", async () => {
    for (let round = 1; round <= RACES; round += 1) {
      const { c, code } = await join();
      const [a, b] = [await verified(), await verified()];
      const answers = await Promise.all([a.recover(code), b.recover(code)]);
      const good = answers.filter((x) => x.status === 200).length;
      expect(good === 1, `winners_${good}:${answers.map((x) => x.code).join("+")}`);
      expect(!(await signedIn(c)), "old_session_open");
    }
  });

  await check("H6", "Another number waits 48 hours, and the owner can stop it", async () => {
    const { c, code } = await join();
    const asked = await (await verified(OTHER)).recover(code);
    expect(asked.data?.next === "waiting", `asked:${asked.code}`);
    expect((await c.on("GET account")).data?.numberChangesAt, "not_told");
    expect(
      (await c.on("POST account/cancel-change", { withoutCode: false })).status === 200,
      "stop_refused",
    );
    clock.advanceSeconds(49 * HOUR);
    expect((await (await verified(OTHER)).recover(code)).code === "code_wrong", "still_works");

    const second = await join();
    await (await verified(OTHER)).recover(second.code);
    clock.advanceSeconds(48 * HOUR);
    const done = await verified(OTHER);
    expect((await done.recover(second.code)).data?.next === "recovery_code", "not_opened");
    expect((await done.on("GET account")).data?.ending === "02", "number");
    expect(!(await signedIn(second.c)), "old_session_open");
  });

  await check("H7", "A signed-in customer changes the number", async () => {
    const { c, code } = await join();
    const started = await c.on("POST account/change-number", { phone: OTHER, code });
    expect(started.status === 200, `change_refused:${started.code}`);
    await deliver(message(String(started.data!.message), { from: `91${OTHER}` }));
    const done = await c.on("POST signin/finish", { choice: "continue" });
    expect(done.data?.next === "recovery_code", `finish:${done.code}`);
    expect((await c.on("GET account")).data?.ending === "02", "number");
  });

  await check("H8", "Two accounts adding one order at the same moment: one gets it", async () => {
    for (let round = 1; round <= RACES; round += 1) {
      const [{ c: a }, { c: b }] = [await join(), await join()];
      const ref = await order(a);
      for (const [n, v] of a.cookies) if (n.includes("order")) b.cookies.set(n, v);
      const both = await Promise.all(
        [a, b].map((x) => x.on("POST account/orders/[ref]/link", {}, ref)),
      );
      const good = both.filter((x) => x.status === 200).length;
      expect(good === 1, `winners_${good}:round_${round}:${both.map((x) => x.code).join("+")}`);
    }
  });

  await check("H9", "Signing out everywhere ends every session, copies too", async () => {
    const { c } = await join();
    expect((await c.on("POST account/remember-browser")).status === 200, "remember_refused");
    const again = await verified(NUMBER, c.twin());
    expect((await again.on("POST signin/finish", { choice: "continue" })).status === 200, "again");
    const copy = again.twin();
    const out = await again.on("POST account/sign-out", { scope: "everywhere", forget: false });
    expect(out.status === 200, `refused:${out.code}`);
    for (const x of [c, again, copy]) expect(!(await signedIn(x)), "still_open");
  });

  if (input.site) {
    const { endpoint, projectId, key } = input.site;
    await check("H10", "The website's own hosted settings open an account", async () => {
      const { c } = await join();
      const base64 = (value: Buffer) => value.toString("base64");
      const env = {
        ARTHAVEDA_ACCOUNTS: "appwrite",
        ARTHAVEDA_DATA_KEY_V1: base64(keys.data),
        ARTHAVEDA_LOOKUP_KEY: base64(keys.lookup),
        ARTHAVEDA_GUEST_SECRET: base64(keys.guest),
        ARTHAVEDA_ACCOUNT_SECRET: base64(own.secret),
        ARTHAVEDA_CHECKOUT_ORIGIN: ORIGIN,
        APPWRITE_SITE_API_ENDPOINT: endpoint,
        APPWRITE_SITE_PROJECT_ID: projectId,
        ARTHAVEDA_WHATSAPP_APP_SECRET: randomBytes(16).toString("hex"),
        ARTHAVEDA_WHATSAPP_VERIFY_TOKEN: randomBytes(16).toString("hex"),
        ARTHAVEDA_WHATSAPP_PHONE_NUMBER_ID: own.whatsapp.phoneNumberId,
        ARTHAVEDA_WHATSAPP_ACCOUNT_ID: own.whatsapp.accountId,
        ARTHAVEDA_WHATSAPP_NUMBER: own.whatsapp.number,
      };
      const headers = c.headers();
      headers.set("x-appwrite-key", key);
      const runtime = await resolveAccountRuntime(env, headers, { write: () => undefined });
      expect(runtime, "settings_refused");
      const page = await signInPage(headers, runtime);
      expect(page.ok && page.data.signedIn, `page:${page.ok ? "signed_out" : page.code}`);
    });
  }

  await check(
    "H11",
    "Deleting empties the account, and the clean-up empties the rest",
    async () => {
      const { c } = await join();
      const known = new Set((await accounts()).map((r) => r.$id));
      expect((await c.on("POST account/delete", { confirm: true })).status === 200, "refused");
      expect(!(await signedIn(c)), "still_open");
      const kept = new Set((await accounts()).map((r) => r.$id));
      const [gone] = [...known].filter((id) => !kept.has(id));
      const row = gone ? await input.rows.get("customers", gone) : null;
      for (const name of ["phoneSealed", "phoneLookup", "phoneVerifiedAt", "retainUntil"]) {
        expect(row && (row[name] ?? null) === null, `not_empty:${name}`);
      }
      const mine = scopedStore(onlyMine(store, seen.isMine), "retention");
      const cleanUp = () =>
        runAccountRetention({ store: mine, clock }, { apply: true, requestId: `cli_${tag}` });
      clock.advanceSeconds(731 * DAY);
      let left = 1;
      for (let round = 0; round < 10 && left > 0; round += 1) {
        await cleanUp();
        left = (await accounts()).length;
      }
      expect(left === 0, `accounts_left_${left}`);
      for (const table of ACCOUNT_TABLES) {
        for (const saved of await rowsOf(table)) {
          for (const name of [
            "browserHash",
            "secretHash",
            "phoneLookup",
            "senderLookup",
            "label",
          ]) {
            expect((saved[name] ?? null) === null, `not_empty:${table}.${name}`);
          }
        }
      }
    },
  );

  measured.reads = use.reads;
  measured.writes = use.writes;
  return { results, measured };
}
