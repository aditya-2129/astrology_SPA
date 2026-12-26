import { describe, expect, it } from "vitest";
import {
  RELEASE_SCHEMA_VERSION,
  registryDefaults,
  revisionChecksum,
  revisionRowId,
  validateReleaseContent,
  type ReleaseContent,
  type ReleaseProduct,
  type ReleaseProductVersion,
  type ReleaseSource,
} from "@arthaveda/core";

/** A source exactly as the draft workflow writes it, with optional damage on top. */
function source(input: Partial<ReleaseSource> = {}): ReleaseSource {
  const fields = {
    scope: "global" as const,
    scopeId: "*",
    key: "site.notice",
    version: 1,
    value: "hello" as unknown,
    isPublic: true,
    ...input,
  };
  return {
    ...fields,
    id: input.id ?? revisionRowId(fields.scope, fields.scopeId, fields.key, Number(fields.version)),
    checksum:
      input.checksum ??
      revisionChecksum({ ...fields, value: fields.value === undefined ? null : fields.value }),
  };
}

const version: ReleaseProductVersion = {
  id: "v1",
  productId: "p1",
  version: 1,
  checksum: "a".repeat(64),
  priceMinor: 0,
  currency: "INR",
  languageCodes: ["en"],
};
const product: ReleaseProduct = {
  id: "p1",
  status: "active",
  publishedVersionId: "v1",
  slug: "one",
  kind: "birth_report",
  sortOrder: 0,
};

const content = (overrides: Partial<ReleaseContent> = {}): ReleaseContent => ({
  schema: RELEASE_SCHEMA_VERSION,
  mark: "test",
  categories: [],
  pages: [],
  defaults: registryDefaults(),
  sources: [source()],
  flags: [],
  languages: [
    {
      code: "en",
      englishName: "English",
      nativeName: "English",
      script: "Latn",
      direction: "ltr",
      fontKey: "noto-sans",
      status: "enabled",
      sortOrder: 0,
      rev: 0,
    },
  ],
  providers: [],
  products: [product],
  productVersions: [version],
  ...overrides,
});

const rejects = (value: ReleaseContent) =>
  expect(() => validateReleaseContent(value)).toThrow(/Invalid configuration/);
const without = <T extends object>(value: T, field: keyof T) => {
  const copy = { ...value };
  delete copy[field];
  return copy;
};

describe("release source metadata", () => {
  it("accepts a source as the workflow writes it, at every scope", () => {
    expect(() =>
      validateReleaseContent(
        content({
          sources: [
            source(),
            source({ scope: "product", scopeId: "p1", isPublic: false }),
            source({ scope: "product_version", scopeId: "v1", version: 7 }),
          ],
        }),
      ),
    ).not.toThrow();
  });

  it.each(["id", "scope", "scopeId", "key", "version", "checksum", "isPublic", "value"] as const)(
    "requires %s",
    (field) => {
      rejects(content({ sources: [without(source(), field) as ReleaseSource] }));
    },
  );

  it.each<[string, Record<string, unknown>]>([
    ["a numeric ID", { id: 1 }],
    ["an ID that does not match its identity", { id: "set_other" }],
    ["a system scope", { scope: "system" }],
    ["a malformed scope ID", { scopeId: "../p1" }],
    ["an unknown key", { key: "unknown.key" }],
    ["a zero version", { version: 0 }],
    ["a text version", { version: "1" }],
    ["a short checksum", { checksum: "c" }],
    ["a wrong checksum", { checksum: "b".repeat(64) }],
    ["a text visibility flag", { isPublic: "true" }],
    ["an invalid value", { value: 5 }],
    ["an extra field", { label: "x" }],
  ])("refuses %s", (_name, damage) => {
    rejects(content({ sources: [{ ...source(), ...damage } as ReleaseSource] }));
  });

  it("refuses a value or visibility changed after the checksum was taken", () => {
    rejects(content({ sources: [{ ...source(), value: "changed" }] }));
    rejects(content({ sources: [{ ...source(), isPublic: false }] }));
  });

  it("refuses a private key marked public, even with a matching checksum", () => {
    rejects(
      content({
        sources: [source({ key: "limits.familyProfiles", value: 2, isPublic: true })],
      }),
    );
  });

  it("refuses a repeated source", () => {
    rejects(content({ sources: [source(), source()] }));
    rejects(content({ sources: [source(), source({ version: 2 })] }));
  });
});

describe("release catalogue metadata", () => {
  it("accepts optional definition references and a paused product without its version", () => {
    expect(() =>
      validateReleaseContent(
        content({
          products: [
            product,
            { ...product, id: "p2", slug: "two", status: "paused", publishedVersionId: "gone" },
          ],
          productVersions: [
            {
              ...version,
              formDefinitionId: "form-1",
              calculationPlanId: "plan-1",
              reportDefinitionId: "report-1",
              pdfTemplateId: "pdf-1",
              languageCodes: [],
            },
          ],
        }),
      ),
    ).not.toThrow();
  });

  it.each<[string, Record<string, unknown>]>([
    ["a malformed ID", { id: "p 1" }],
    ["a retired status", { status: "retired" }],
    ["an unknown status", { status: "undefined" }],
    ["a numeric version reference", { publishedVersionId: 1 }],
    ["a missing version reference target", { publishedVersionId: "v9" }],
    ["an extra field", { price: 1 }],
  ])("refuses a product with %s", (_name, damage) => {
    rejects(content({ products: [{ ...product, ...damage } as ReleaseProduct] }));
  });

  it("refuses a product that publishes another product's version", () => {
    rejects(
      content({
        products: [product, { ...product, id: "p2", slug: "two", status: "paused" }],
      }),
    );
  });

  it.each<[string, Record<string, unknown>]>([
    ["a malformed ID", { id: "" }],
    ["an unknown parent product", { productId: "p9" }],
    ["a zero version number", { version: 0 }],
    ["a fractional version number", { version: 1.5 }],
    ["a malformed checksum", { checksum: "A".repeat(64) }],
    ["an unsupported currency", { currency: "EUR" }],
    ["a negative price", { priceMinor: -1 }],
    ["a fractional price", { priceMinor: 0.5 }],
    ["a malformed language code", { languageCodes: ["English"] }],
    ["an undefined language code", { languageCodes: ["en", "fr"] }],
    ["a repeated language code", { languageCodes: ["en", "en"] }],
    ["a malformed definition reference", { formDefinitionId: "a/b" }],
    ["an extra field", { definitionJson: "{}" }],
  ])("refuses a product version with %s", (_name, damage) => {
    rejects(content({ productVersions: [{ ...version, ...damage } as ReleaseProductVersion] }));
  });

  it.each(["id", "productId", "version", "checksum", "priceMinor", "currency"] as const)(
    "requires the product version's %s",
    (field) => {
      rejects(content({ productVersions: [without(version, field) as ReleaseProductVersion] }));
    },
  );
});
