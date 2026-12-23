/** Reads the mutable inputs that a release freezes and that can restrict it later. */
import type {
  FlagRecord,
  LanguageRecord,
  ProviderRecord,
  ReleaseProduct,
  ReleaseProductVersion,
} from "@arthaveda/core";
import type { Row, RowStore } from "../store/port.ts";
import { listAll } from "./configuration-rows.ts";

/** Only an unset column is omitted. A wrong type is kept so that validation refuses it. */
const optional = <K extends string>(key: K, value: unknown) =>
  (value === undefined || value === null || value === "" ? {} : { [key]: value }) as {
    [P in K]?: string;
  };

export function rowToFlag(row: Row): FlagRecord {
  return {
    flagKey: String(row.flagKey),
    scope: String(row.scope),
    scopeId: String(row.scopeId),
    isEnabled: row.isEnabled === true,
    rev: Number(row.rev),
  };
}

export function rowToLanguage(row: Row): LanguageRecord {
  return {
    code: String(row.code),
    englishName: String(row.englishName),
    nativeName: String(row.nativeName),
    script: String(row.script),
    direction: String(row.direction),
    fontKey: String(row.fontKey),
    ...optional("fallbackCode", row.fallbackCode),
    status: String(row.status),
    sortOrder: Number(row.sortOrder),
    rev: Number(row.rev),
  };
}

export function rowToProvider(row: Row): ProviderRecord {
  return {
    providerKey: String(row.providerKey),
    kind: String(row.kind),
    adapterKey: String(row.adapterKey),
    mode: String(row.mode),
    ...optional("secretRef", row.secretRef),
    config: JSON.parse(String(row.configJson)) as unknown,
    spendCeilingMicros: Number(row.spendCeilingMicros),
    currency: String(row.currency),
    rev: Number(row.rev),
  };
}

export function rowToProduct(row: Row): ReleaseProduct {
  return {
    id: row.$id,
    status: String(row.status),
    ...optional("publishedVersionId", row.publishedVersionId),
  };
}

export function rowToProductVersion(row: Row): ReleaseProductVersion {
  return {
    id: row.$id,
    // Not coerced: a wrong type must reach validation and be refused.
    productId: row.productId as string,
    version: row.version as number,
    checksum: row.checksum as string,
    priceMinor: row.priceMinor as number,
    currency: row.currency as string,
    languageCodes: (Array.isArray(row.languageCodes)
      ? [...row.languageCodes]
      : (row.languageCodes ?? [])) as string[],
    ...optional("formDefinitionId", row.formDefinitionId),
    ...optional("calculationPlanId", row.calculationPlanId),
    ...optional("reportDefinitionId", row.reportDefinitionId),
    ...optional("pdfTemplateId", row.pdfTemplateId),
  };
}

const by =
  <T>(key: (item: T) => string) =>
  (a: T, b: T) =>
    key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0;

export async function readLiveControls(store: RowStore) {
  const [flags, languages, providers] = await Promise.all([
    listAll(store, "feature_flags"),
    listAll(store, "languages"),
    listAll(store, "service_providers"),
  ]);
  return {
    flags: flags.map(rowToFlag).sort(by((f) => `${f.flagKey}|${f.scope}|${f.scopeId}`)),
    languages: languages.map(rowToLanguage).sort(by((l) => l.code)),
    providers: providers.map(rowToProvider).sort(by((p) => p.providerKey)),
  };
}

/** Products that are not retired, with every published version of them. */
export async function readCatalogue(store: RowStore) {
  const products = (await listAll(store, "products"))
    .map(rowToProduct)
    .filter((p) => p.status !== "retired")
    .sort(by((p) => p.id));
  const ids = new Set(products.map((p) => p.id));
  const productVersions = (
    await listAll(store, "product_versions", [{ field: "status", op: "eq", value: "published" }])
  )
    .map(rowToProductVersion)
    .filter((v) => ids.has(v.productId))
    .sort(by((v) => v.id));
  return { products, productVersions };
}
