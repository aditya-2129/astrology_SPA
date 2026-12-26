/** What can be ordered now. Every page and every order asks again. */
import {
  AppError,
  canonicalJson,
  keyedDigest,
  landingKey,
  releasePage,
  validateFormForPlan,
  type DefinitionPins,
  type FormDisplayModel,
  type PageLanguage,
  type ReleaseContent,
  type ShownNotice,
} from "@arthaveda/core";
import {
  ORDER_REFUSALS,
  createConfigurationReader,
  definitionsForSale,
  isReleasedNotice,
  readReleasedPage,
  releasedNotice,
  reportForNewOrder,
  scopedStore,
  type ConfigurationPins,
  type ConfigurationReader,
  type ContentPin,
  type Row,
  type RowStore,
} from "@arthaveda/database";
import type { Offer, OfferForm } from "../contract.ts";
import { CheckoutError } from "../errors.ts";
import { checkoutStore, guestKey, type CheckoutRuntime } from "../runtime.ts";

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

/** Small public form description safe to send to the browser. */
export const toOfferForm = (model: FormDisplayModel): OfferForm => ({
  schema: model.schema,
  fields: model.fields.map((field) => ({
    key: field.key,
    type: field.type,
    labelKey: field.translationKey,
    required: field.required,
    when: field.when,
    dependsOn: [...field.dependsOn],
    ...(field.options === undefined ? {} : { options: [...field.options] }),
  })),
});

/** Opaque server-authenticated fingerprint binding what the customer reviewed. */
export function offerFingerprint(
  runtime: CheckoutRuntime,
  input: {
    readonly productId: string;
    readonly productSlug: string;
    readonly productVersion: {
      readonly id: string;
      readonly version: number;
      readonly checksum: string;
    };
    readonly definitions: DefinitionPins;
    readonly content: ContentPin;
    readonly reportLanguage: string;
    readonly priceMinor: number | null;
    readonly currency: string;
    readonly emailOffered: boolean;
    readonly form: FormDisplayModel;
    readonly notice: Pick<ShownNotice, "version" | "language">;
  },
): string {
  return keyedDigest(
    guestKey(runtime, "offer"),
    "offer",
    canonicalJson({
      v: 1,
      productId: input.productId,
      productSlug: input.productSlug,
      productVersion: input.productVersion,
      definitions: input.definitions,
      content: input.content,
      reportLanguage: input.reportLanguage,
      priceMinor: input.priceMinor,
      currency: input.currency,
      effectiveOptions: {
        emailOffered: input.emailOffered,
        form: input.form,
      },
      notice: {
        version: input.notice.version,
        language: input.notice.language,
      },
    }),
  );
}

const MAX_CONSISTENT_READS = 3;

function readOnceReader(reader: ConfigurationReader): ConfigurationReader {
  let answer: ReturnType<ConfigurationReader["forNewOrder"]> | undefined;
  return { ...reader, forNewOrder: (input) => (answer ??= reader.forNewOrder(input)) };
}

async function headNow(runtime: CheckoutRuntime) {
  const { activation, releaseNumber, checksum, content } = await createConfigurationReader({
    store: checkoutStore(runtime),
  }).current();
  return { activation, releaseNumber, checksum, content };
}

function isSameHead(
  a: { readonly activation: number; readonly checksum: string },
  b: { readonly activation: number; readonly checksum: string },
) {
  return a.activation === b.activation && a.checksum === b.checksum;
}

export interface ResolvedOffer {
  readonly activation: number;
  readonly checksum: string;
  readonly reader: ConfigurationReader;
  readonly texts: RowStore;
  readonly product: Row;
  readonly version: {
    readonly id: string;
    readonly version: number;
    readonly checksum: string;
    readonly priceMinor: number;
    readonly currency: string;
  };
  readonly values: Readonly<Record<string, unknown>>;
  readonly pins: ConfigurationPins;
  readonly definitions: DefinitionPins;
  readonly contentPin: ContentPin;
  readonly model: FormDisplayModel;
  readonly emailOffered: boolean;
  readonly notice: ShownNotice;
  readonly fingerprint: string;
}

/**
 * Resolves one product, report language, definitions, content and notice against a single verified
 * activation. Retries on concurrent release change and stops if reads stay inconsistent.
 */
export async function resolveConsistentOffer(
  runtime: CheckoutRuntime,
  input: {
    readonly slug?: string;
    readonly productId?: string;
    readonly languageCode: string;
    readonly noticeLanguage: PageLanguage;
    readonly noticeVersion?: string;
  },
): Promise<ResolvedOffer> {
  for (let attempt = 1; attempt <= MAX_CONSISTENT_READS; attempt += 1) {
    const store = readOncePerAnswer(checkoutStore(runtime));
    const reader = readOnceReader(createConfigurationReader({ store }));
    const texts = contentOnce(runtime);
    const product =
      input.slug !== undefined
        ? await findProduct(runtime, input.slug)
        : await store.get("products", input.productId!);
    if (!product || product.status !== "active") throw new CheckoutError("product_unavailable");
    const before = await reader.current();

    const notice = await (async () => {
      if (input.noticeVersion !== undefined) {
        const language = isReleasedNotice(before.content, "order-notice", input.noticeVersion);
        if (!language) return null;
        return releasedNotice(
          scopedStore(runtime.store, "site_reader"),
          before.content,
          "order-notice",
          language,
        );
      }
      return releasedNotice(
        scopedStore(runtime.store, "site_reader"),
        before.content,
        "order-notice",
        input.noticeLanguage,
      );
    })();
    if (!notice) {
      throw new CheckoutError(
        input.noticeVersion !== undefined ? "notice_changed" : "ordering_paused",
      );
    }

    const { version, values, pins } = await reader.forNewOrder({
      productId: product.$id,
      languageCode: input.languageCode,
    });
    const {
      form,
      definitions,
      content: contentPin,
    } = await reportForNewOrder(texts, version, input.languageCode);
    const allDefinitions = await definitionsForSale(texts, version);
    const model = validateFormForPlan(form, allDefinitions.plan.definition);
    const emailOffered = model.emailEnabled && offersEmail(values);
    const fingerprint = offerFingerprint(runtime, {
      productId: product.$id,
      productSlug: String(product.slug),
      productVersion: { id: version.id, version: version.version, checksum: version.checksum },
      definitions,
      content: contentPin,
      reportLanguage: input.languageCode,
      priceMinor: shownPrice(version),
      currency: version.currency,
      emailOffered,
      form: model,
      notice,
    });

    const after = await headNow(runtime);
    if (!isSameHead(before, after)) continue;
    return {
      activation: before.activation,
      checksum: before.checksum,
      reader,
      texts,
      product,
      version,
      values,
      pins,
      definitions,
      contentPin,
      model,
      emailOffered,
      notice,
      fingerprint,
    };
  }
  throw new CheckoutError("unavailable");
}

export async function loadOffer(
  runtime: CheckoutRuntime,
  slug: string,
  language: PageLanguage,
): Promise<Offer> {
  for (let attempt = 1; attempt <= MAX_CONSISTENT_READS; attempt += 1) {
    const store = readOncePerAnswer(checkoutStore(runtime));
    const product = await findProduct(runtime, slug);
    const reader = createConfigurationReader({ store });
    const texts = contentOnce(runtime);
    const before = await reader.current();
    const { content } = before;
    const languages: Offer["languages"][number][] = [];
    const fingerprints: Record<string, string> = {};
    let emailOffered = false;
    let priceMinor: number | null = null;
    let model: FormDisplayModel | null = null;
    let refusal: unknown = new CheckoutError("ordering_paused");

    // Without a published notice there is nothing to agree to, and so no order.
    const notice = await releasedNotice(
      scopedStore(runtime.store, "site_reader"),
      content,
      "order-notice",
      language,
    );
    if (!notice) throw new CheckoutError("ordering_paused");

    for (const { code } of content.languages) {
      try {
        const { version, values } = await reader.forNewOrder({
          productId: product.$id,
          languageCode: code,
        });
        // Nobody fills in the form for a report that cannot be made at the moment.
        const {
          form,
          definitions,
          content: contentPin,
        } = await reportForNewOrder(texts, version, code);
        const allDefinitions = await definitionsForSale(texts, version);
        model = validateFormForPlan(form, allDefinitions.plan.definition);
        emailOffered = model.emailEnabled && offersEmail(values);
        priceMinor = shownPrice(version);
        fingerprints[code] = offerFingerprint(runtime, {
          productId: product.$id,
          productSlug: slug,
          productVersion: { id: version.id, version: version.version, checksum: version.checksum },
          definitions,
          content: contentPin,
          reportLanguage: code,
          priceMinor,
          currency: version.currency,
          emailOffered,
          form: model,
          notice,
        });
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
    if (languages.length === 0 || !model) throw refusal;

    const after = await headNow(runtime);
    if (!isSameHead(before, after)) continue;
    return {
      slug,
      productName: await nameNow(runtime, content, product, language),
      priceMinor,
      languages,
      emailOffered,
      time: { precisions: model.precisions, margins: model.margins },
      form: toOfferForm(model),
      fingerprints,
      notice,
      simulated: runtime.mode === "simulated",
    };
  }
  throw new CheckoutError("unavailable");
}

export const offersEmail = (values: Readonly<Record<string, unknown>>) =>
  (values["delivery.policy"] as { emailOptional?: unknown } | undefined)?.emailOptional === true;
