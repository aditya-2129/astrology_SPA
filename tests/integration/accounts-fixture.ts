/** Browsers that sign in, and signed made-up messages as Meta would send them. */
import {
  handleAccount,
  handleWhatsApp,
  type AccountRouteName,
  type AccountRuntime,
  type FinishResult,
} from "@arthaveda/accounts";
import {
  messageCall,
  signBody,
  simulatedAccounts,
  type SimulatedMessage,
} from "@arthaveda/accounts/simulated-whatsapp";
import type { RowStore } from "@arthaveda/database";
import {
  KNOWN_NUMBER,
  ORIGIN,
  OTHER_NUMBER,
  Shopper,
  checkoutFixture,
  type Answer,
  type CallOptions,
} from "./checkout-fixture.ts";

export { KNOWN_NUMBER, ORIGIN, OTHER_NUMBER };
export const NOTICE = "account-notice.v1";
export const PHONE_CHROME =
  "Mozilla/5.0 (Linux; Android 15; Pixel) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Mobile Safari/537.36";

export async function accountsFixture(options: Parameters<typeof checkoutFixture>[0] = {}) {
  const base = await checkoutFixture(options);
  const own = simulatedAccounts("made-up-test-seed-0001");
  const accountsFor = (over: { address?: string; store?: RowStore } = {}): AccountRuntime => ({
    checkout: base.runtimeFor(over),
    ...own,
  });
  const accounts = accountsFor();
  const deliver = (body: string, headers: Record<string, string> = {}, runtime = accounts) =>
    handleWhatsApp(
      new Request(`${ORIGIN}/api/webhooks/whatsapp`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-hub-signature-256": signBody(own.whatsapp.appSecret, body),
          ...headers,
        },
        body,
      }),
      { runtime },
    );
  /** A genuine call holding one message. Returns the status Meta sees. */
  const send = async (message: Partial<SimulatedMessage> & { text: string }) => {
    const full = { from: `91${KNOWN_NUMBER}`, at: base.clock.nowMs(), ...message };
    return (await deliver(JSON.stringify(messageCall(own.whatsapp, [full])))).status;
  };
  return { ...base, accounts, accountsFor, own, deliver, send };
}
export type AccountsFixture = Awaited<ReturnType<typeof accountsFixture>>;

export class Customer extends Shopper {
  readonly f: AccountsFixture;
  accounts: AccountRuntime;
  text = "";
  phone = KNOWN_NUMBER;

  constructor(f: AccountsFixture, accounts = f.accounts) {
    super(f);
    this.f = f;
    this.accounts = accounts;
  }

  accountRequest(route: AccountRouteName, ref = "", options: CallOptions = {}): Request {
    const [method, pattern] = route.split(" ") as [string, string];
    const headers = new Headers({ host: "127.0.0.1:3187", "user-agent": PHONE_CHROME });
    if (method !== "GET") {
      headers.set("origin", ORIGIN);
      headers.set("sec-fetch-site", "same-origin");
      headers.set("content-type", "application/json");
      headers.set("x-arthaveda-account", "1");
    }
    headers.set("cookie", [...this.cookies].map(([n, v]) => `${n}=${v}`).join("; "));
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

  async on(route: AccountRouteName, body?: unknown, ref = "", more: CallOptions = {}) {
    const request = this.accountRequest(route, ref, { body, ...more });
    const response = await handleAccount(route, request, { runtime: this.accounts });
    for (const header of response.headers.getSetCookie()) {
      const [pair] = header.split(";") as [string];
      const at = pair.indexOf("=");
      if (pair.slice(at + 1)) this.cookies.set(pair.slice(0, at), pair.slice(at + 1));
      else this.cookies.delete(pair.slice(0, at));
    }
    const answer = (await response.json()) as Record<string, unknown>;
    return {
      status: response.status,
      code: answer.code as string | undefined,
      data: answer.data,
      body: answer,
      headers: response.headers,
    } as Answer;
  }

  headers(): Headers {
    return new Headers({
      host: "127.0.0.1:3187",
      cookie: [...this.cookies].map(([n, v]) => `${n}=${v}`).join("; "),
    });
  }

  async begin(phone = KNOWN_NUMBER) {
    this.phone = phone;
    const answer = await this.on("POST signin/start", { phone });
    this.text = answer.data?.message ?? "";
    return answer;
  }
  /** Sends the shown text from the typed number. */
  message(over: Partial<SimulatedMessage> = {}) {
    return this.f.send({ text: this.text, from: `91${this.phone}`, ...over });
  }
  finish() {
    return this.on("POST signin/finish", { choice: "continue" });
  }
  create() {
    return this.on("POST signin/finish", { choice: "new", noticeVersion: NOTICE, agree: true });
  }
  recover(code: string) {
    return this.on("POST signin/recover", { code });
  }
  async verified(phone = KNOWN_NUMBER, over: Partial<SimulatedMessage> = {}): Promise<this> {
    const started = await this.begin(phone);
    if (started.code) throw new Error(`start refused: ${started.code}`);
    await this.message(over);
    return this;
  }
  /** A new account. Returns its recovery code. */
  async join(phone = KNOWN_NUMBER): Promise<string> {
    await this.verified(phone);
    const answer = await this.create();
    if (answer.code) throw new Error(`create refused: ${answer.code}`);
    return (answer.data as Extract<FinishResult, { next: "recovery_code" }>).code;
  }
  remember() {
    return this.on("POST account/remember-browser");
  }
  account() {
    return this.on("GET account");
  }
}
export const ACCOUNT_COOKIE = "av_account_sim";
export const BROWSER_COOKIE = "av_browser_sim";
export const SIGNIN_COOKIE = "av_signin_sim";
