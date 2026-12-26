/** What can be ordered now. Every page and every order asks again. */
import {
  AppError,
  landingKey,
  releasePage,
  type PageLanguage,
  type ReleaseContent,
} from "@arthaveda/core";
import {
  ORDER_REFUSALS,
  createConfigurationReader,
  readReleasedPage,
  releasedNotice,
  reportForNewOrder,
  scopedStore,
  type Row,
  type RowStore,
} from "@arthaveda/database";
import type { Offer } from "../contract.ts";
import { CheckoutError } from "../errors.ts";
import { checkoutStore, type CheckoutRuntime } from "../runtime.ts";

/** For a report without a page of its own, and while the pages cannot be read. */
const PLAIN_NAMES: Record<PageLanguage, { [kind: string]: string; other: string }> = {
  en: { birth_report: "Birth report", other: "Report" },
  hi: { birth_report: "जन्म कुंडली रिपोर्ट", other: "रिपोर्ट" },
};
const plainName = (row: Row | null, language: PageLanguage) =>
  PLAIN_NAMES[language][String(row?.kind)] ?? PLAIN_NAMES[language].other;

/**
 * The names of reports, as their published pages say them, from the copy that visitors see too.
 * An order can always be opened, so a page that cannot be read only makes the name plainer.
 */
export function productNames(runtime: CheckoutRuntime, language: PageLanguage) {
  const store = scopedStore(runtime.store, "site_reader");
  return async (row: Row | null): Promise<string> => {
    try {
      const site = await runtime.site.site(store);
      const page = await runtime.site.page(store, site, landingKey(String(row?.slug)), language);
      if (page?.kind === "page") return page.heading;
    } catch {
      // The plain name below.
    }
    return plainName(row, language);
  };
}

/** The same for someone who is about to order, from the release that the offer was read from. */
async function nameNow(
  runtime: CheckoutRuntime,
  content: ReleaseContent,
  row: Row,
  language: PageLanguage,
): Promise<string> {
  const named = releasePage(content, landingKey(String(row.slug)), language);
  if (!named) return plainName(row, language);
  const { definition } = await readReleasedPage(scopedStore(runtime.store, "site_reader"), named);
  return definition.kind === "page" ? definition.heading : plainName(row, language);
}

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

/** Zero means that nobody has decided. It is never shown as free. */
export const shownPrice = ({ priceMinor }: { readonly priceMinor: number }) =>
  priceMinor > 0 ? priceMinor : null;

export async function loadOffer(
  runtime: CheckoutRuntime,
  slug: string,
  language: PageLanguage,
): Promise<Offer> {
  const store = readOncePerAnswer(checkoutStore(runtime));
  const product = await findProduct(runtime, slug);
  const reader = createConfigurationReader({ store });
  const texts = contentOnce(runtime);
  const { content } = await reader.current();
  const languages: Offer["languages"][number][] = [];
  let emailOffered = false;
  let priceMinor: number | null = null;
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
      priceMinor = shownPrice(version);
      languages.push({ code, name: languageName(await languageRow(runtime, code), code) });
    } catch (error) {
      const isLanguage =
        error instanceof AppError &&
        (error.message === ORDER_REFUSALS.language || error.detailCode === "language_missing");
      if (!isLanguage) {
        refusal = error;
        break;
      }
    }
  }
  if (languages.length === 0) throw refusal;
  // Without a published notice there is nothing to agree to, and so no order.
  const notice = await releasedNotice(
    scopedStore(runtime.store, "site_reader"),
    content,
    "order-notice",
    language,
  );
  if (!notice) throw new CheckoutError("ordering_paused");
  return {
    slug,
    productName: await nameNow(runtime, content, product, language),
    priceMinor,
    languages,
    emailOffered,
    time,
    notice,
    simulated: runtime.mode === "simulated",
  };
}

export const offersEmail = (values: Readonly<Record<string, unknown>>) =>
  (values["delivery.policy"] as { emailOptional?: unknown } | undefined)?.emailOptional === true;
