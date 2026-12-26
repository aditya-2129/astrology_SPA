/**
 * Made-up orders for the local simulator, taken the whole way: order form, engine with simulated
 * answers, delivery. One is finished in each language, one waits for a decision, and in one a rule
 * was withdrawn before delivery.
 */
import { createLogger, defaultClock } from "@arthaveda/core";
import { createSimulatedSender } from "@arthaveda/astrology";
import {
  CHECKOUT_REQUEST_HEADER,
  handleCheckout,
  type CheckoutRouteName,
} from "@arthaveda/checkout";
import {
  openReport,
  simulatedPersonalKeys,
  type MemoryFileStore,
  type MemoryRowStore,
} from "@arthaveda/database";
import { handleDeliveryRequest } from "@arthaveda/delivery-engine";
import { SOURCE_PLACE, createPdfMaker } from "@arthaveda/pdf";
import { handleReportRequest } from "@arthaveda/report-engine";
import { simulatedCheckoutOn } from "@arthaveda/checkout/simulated";
import { contentIn } from "./report-hosted-shared.ts";

const ORIGIN = "http://127.0.0.1:3187";
/** Mumbai, from the town list. The people are made up. */
const TOWN = "1275339";
const ORDERS = [
  { name: "english", language: "en", person: "Madeup Asha", birthTime: "10:47" },
  { name: "hindi", language: "hi", person: "Madeup Ravi", birthTime: "10:47" },
  { name: "waiting", language: "en", person: "Madeup Meena", birthTime: "04:47" },
  { name: "withdrawn", language: "en", person: "Madeup Kiran", birthTime: "14:20" },
] as const;

export interface SimulatedReport {
  readonly name: (typeof ORDERS)[number]["name"];
  readonly ref: string;
  readonly orderId: string;
  /** Opens the order in a browser of the same simulator, and nowhere else. */
  readonly cookie: { readonly name: string; readonly value: string };
}

export async function addSimulatedReports(
  store: MemoryRowStore,
  files: MemoryFileStore,
  seed: string,
  set: string,
): Promise<readonly SimulatedReport[]> {
  const logger = createLogger(() => undefined);
  const keys = simulatedPersonalKeys(seed);
  const runtime = {
    ...simulatedCheckoutOn(store, { seed, origin: ORIGIN }, logger),
    fixtureStart: true,
  };

  async function place(order: (typeof ORDERS)[number]): Promise<SimulatedReport> {
    let cookie = "";
    const call = async (route: CheckoutRouteName, body: object) => {
      const request = new Request(`${ORIGIN}/api/${route.split(" ")[1]!}`, {
        method: "POST",
        headers: {
          origin: ORIGIN,
          "sec-fetch-site": "same-origin",
          "content-type": "application/json",
          [CHECKOUT_REQUEST_HEADER]: "1",
          ...(cookie ? { cookie } : {}),
        },
        body: JSON.stringify(body),
      });
      const response = await handleCheckout(route, request, { runtime });
      cookie = response.headers.getSetCookie()[0]?.split(";")[0] ?? cookie;
      const answer = (await response.json()) as { data?: { ref: string }; [key: string]: unknown };
      if (!answer.data) throw new Error(`Made-up order refused: ${JSON.stringify(answer)}`);
      return answer.data;
    };
    const { ref } = await call("POST checkout/start", { product: "syn-dhan-yog" });
    const before = new Set(Object.keys(store.snapshot().tables.orders ?? {}));
    await call("POST checkout/submit", {
      ref,
      language: "en",
      noticeVersion:
        process.env.ARTHAVEDA_SIM_WORKERS === "1" ? "order-notice.v2" : "order-notice.v1",
      priceMinor: null,
      buyer: { name: order.person, phone: "9000000003" },
      subject: {
        relation: "self",
        birthDate: "1987-11-23",
        timePrecision: "exact",
        birthTime: order.birthTime,
        placeId: TOWN,
      },
      choices: { data_processing: true, delivery_whatsapp: false, profile_saving: false },
    });
    const orderId = Object.keys(store.snapshot().tables.orders ?? {}).find(
      (id) => !before.has(id),
    )!;
    // The made-up settings offer English only, as on the website. The engine reads the order.
    if (order.language !== "en") {
      await store.commit([
        {
          kind: "update",
          table: "orders",
          rowId: orderId,
          data: { languageCode: order.language },
        },
      ]);
    }
    const at = cookie.indexOf("=");
    return {
      name: order.name,
      ref,
      orderId,
      cookie: { name: cookie.slice(0, at), value: cookie.slice(at + 1) },
    };
  }

  const placed: SimulatedReport[] = [];
  for (const order of ORDERS) placed.push(await place(order));
  const drain = {
    method: "POST",
    body: JSON.stringify({ version: 1, action: "drain", limit: 5 }),
  };
  await handleReportRequest(drain, {
    store,
    clock: defaultClock,
    logger,
    calculation: {
      sender: createSimulatedSender(),
      keys,
      timeoutMs: 1_000,
      sleep: async () => undefined,
    },
    pdf: { maker: createPdfMaker(SOURCE_PLACE), files },
  });

  // A rule that stands in one of the reports and in none of the others.
  const tables = store.snapshot().tables;
  const rulesOf = (name: SimulatedReport["name"]) => {
    const { orderId } = placed.find((order) => order.name === name)!;
    const row = Object.values(tables.reports ?? {}).find((r) => r.orderId === orderId);
    if (!row) throw new Error(`No made-up report for ${name}`);
    return openReport(keys, row).chapters.flatMap((c) => c.statements.map((s) => s.rule.key));
  };
  const others = new Set((["english", "hindi", "waiting"] as const).flatMap(rulesOf));
  const only = rulesOf("withdrawn").find((key) => !others.has(key));
  if (!only) throw new Error("No rule to withdraw");
  await contentIn(store, set).withdraw(only);
  await handleDeliveryRequest(drain, { store, clock: defaultClock, logger, keys, files });
  return placed;
}
