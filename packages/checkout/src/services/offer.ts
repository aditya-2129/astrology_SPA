/** What can be ordered now. Every page and every order asks again. */
import { AppError } from "@arthaveda/core";
import {
  ORDER_REFUSALS,
  createConfigurationReader,
  reportForNewOrder,
  scopedStore,
  type Row,
  type RowStore,
} from "@arthaveda/database";
import type { Offer } from "../contract.ts";
import { CheckoutError } from "../errors.ts";
import { ORDER_NOTICE } from "../notice.ts";
import { checkoutStore, type CheckoutRuntime } from "../runtime.ts";

/** Working names. Product texts come with Phase 14. */
const PRODUCT_NAMES: Record<string, string> = { birth_report: "Birth report" };
export const productName = (row: Row | null) => PRODUCT_NAMES[String(row?.kind)] ?? "Report";

export const languageName = (row: Row | null, code: string) => {
  if (!row) return code;
  const [english, native] = [String(row.englishName), String(row.nativeName)];
  return english === native ? english : `${native} (${english})`;
};

export async function findProduct(runtime: CheckoutRuntime, slug: string): Promise<Row> {
  const [row] = await checkoutStore(runtime).list("products", {
    filters: [{ field: "slug", op: "eq", value: slug }],
    limit: 1,
  });
  if (!row || row.status !== "active") throw new CheckoutError("product_unavailable");
  return row;
}

export const languageRow = async (runtime: CheckoutRuntime, code: string) =>
  (
    await checkoutStore(runtime).list("languages", {
      filters: [{ field: "code", op: "eq", value: code }],
      limit: 1,
    })
  )[0] ?? null;

/**
 * Each row is read once for one answer. Every language is checked against the same settings, and
 * reading them again for each would multiply the use of the database.
 */
export function readOncePerAnswer(store: RowStore): RowStore {
  const answers = new Map<string, Promise<unknown>>();
  const once = <T>(key: string, read: () => Promise<T>): Promise<T> => {
    const known = answers.get(key) as Promise<T> | undefined;
    if (known) return known;
    const answer = read();
    answers.set(key, answer);
    return answer;
  };
  return {
    ...store,
    get: (table, rowId) => once(`${table}/${rowId}`, () => store.get(table, rowId)),
    list: (table, query) =>
      once(`${table}?${JSON.stringify(query)}`, () => store.list(table, query)),
  };
}

/** What a report is made of, read once for one answer however often it is looked at. */
export const contentOnce = (runtime: CheckoutRuntime) =>
  readOncePerAnswer(scopedStore(runtime.store, "content_reader"));

export async function loadOffer(runtime: CheckoutRuntime, slug: string): Promise<Offer> {
  const store = readOncePerAnswer(checkoutStore(runtime));
  const product = await findProduct(runtime, slug);
  const reader = createConfigurationReader({ store });
  const texts = contentOnce(runtime);
  const { content } = await reader.current();
  const languages: Offer["languages"][number][] = [];
  let emailOffered = false;
  let time: Offer["time"] = { precisions: [], margins: [] };
  let refusal: unknown = new CheckoutError("ordering_paused");
  for (const { code } of content.languages) {
    try {
      const { version, values } = await reader.forNewOrder({
        productId: product.$id,
        languageCode: code,
      });
      // Nobody fills in the form for a report that cannot be made at the moment.
      const { form } = await reportForNewOrder(texts, version, code);
      time = { precisions: form.precisions, margins: form.margins };
      emailOffered = offersEmail(values);
      languages.push({ code, name: languageName(await languageRow(runtime, code), code) });
    } catch (error) {
      const language =
        error instanceof AppError &&
        (error.message === ORDER_REFUSALS.language || error.detailCode === "language_missing");
      if (!language) {
        refusal = error;
        break;
      }
    }
  }
  if (languages.length === 0) throw refusal;
  return {
    slug,
    productName: productName(product),
    languages,
    emailOffered,
    time,
    notice: ORDER_NOTICE,
    simulated: runtime.mode === "simulated",
  };
}

export const offersEmail = (values: Readonly<Record<string, unknown>>) =>
  (values["delivery.policy"] as { emailOptional?: unknown } | undefined)?.emailOptional === true;
