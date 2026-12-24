/** What can be ordered now. Every page and every order asks again. */
import { AppError } from "@arthaveda/core";
import { ORDER_REFUSALS, createConfigurationReader, type Row } from "@arthaveda/database";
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

export async function loadOffer(runtime: CheckoutRuntime, slug: string): Promise<Offer> {
  const store = checkoutStore(runtime);
  const product = await findProduct(runtime, slug);
  const reader = createConfigurationReader({ store });
  const { content } = await reader.current();
  const languages: Offer["languages"][number][] = [];
  let emailOffered = false;
  let refusal: unknown = new CheckoutError("ordering_paused");
  for (const { code } of content.languages) {
    try {
      const { values } = await reader.forNewOrder({ productId: product.$id, languageCode: code });
      emailOffered = offersEmail(values);
      languages.push({ code, name: languageName(await languageRow(runtime, code), code) });
    } catch (error) {
      const language = error instanceof AppError && error.message === ORDER_REFUSALS.language;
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
    notice: ORDER_NOTICE,
    simulated: runtime.mode === "simulated",
  };
}

export const offersEmail = (values: Readonly<Record<string, unknown>>) =>
  (values["delivery.policy"] as { emailOptional?: unknown } | undefined)?.emailOptional === true;
