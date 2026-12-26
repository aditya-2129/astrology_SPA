/** Form schema 2, translation checks, plan checks and shared client/server form rules. */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  FORM_CONDITIONS,
  REGISTERED_FORM_TRANSLATION_KEYS,
  definitionChecksum,
  evaluateFormVisibility,
  isFormConditionMet,
  missingFormTranslations,
  parseFormDefinition,
  parsePlanDefinition,
  toFormModel,
  validateFormForPlan,
  type FormCondition,
  type FormDefinitionV2,
  type FormFieldDefinition,
} from "@arthaveda/core";
import type { Offer } from "@arthaveda/checkout/contract";
import { describe, expect, it } from "vitest";
import { en } from "../../apps/web/src/text/en.ts";
import { hi } from "../../apps/web/src/text/hi.ts";
import {
  agreementKey,
  birthBody,
  checkForm,
  clearHiddenValues,
  emptyForm,
  errorFieldOrder,
  isFieldVisible,
  toBody,
} from "../../apps/web/src/lib/checkout-form.ts";
import { readContent } from "./content-fixture.ts";

const originalFile = readContent("definitions.json") as {
  form: { key: string; version: number; definition: object };
  plan: { definition: object };
};
const schema2Fixture = JSON.parse(
  readFileSync(resolve(import.meta.dirname, "../fixtures/form-schema-2.json"), "utf8"),
) as FormDefinitionV2;

const flatKeys = (value: unknown, prefix = ""): string[] =>
  typeof value === "string"
    ? [prefix]
    : Object.entries(value as object).flatMap(([k, v]) =>
        flatKeys(v, prefix ? `${prefix}.${k}` : k),
      );

const changeV2 = (mutate: (form: FormDefinitionV2 & { fields: FormFieldDefinition[] }) => void) => {
  const copy = structuredClone(schema2Fixture) as FormDefinitionV2 & {
    fields: FormFieldDefinition[];
  };
  mutate(copy);
  return copy;
};

const offerFrom = (
  form: ReturnType<typeof parseFormDefinition>,
  over: Partial<Offer> = {},
): Offer => {
  const model = toFormModel(form);
  return {
    slug: "syn-dhan-yog",
    productName: "Dhan Yog",
    priceMinor: null,
    languages: [
      { code: "en", name: "English" },
      { code: "hi", name: "Hindi" },
    ],
    emailOffered: model.emailEnabled,
    time: { precisions: model.precisions, margins: model.margins },
    form: {
      schema: model.schema,
      fields: model.fields.map((f) => ({
        key: f.key,
        type: f.type,
        labelKey: f.translationKey,
        required: f.required,
        when: f.when,
        dependsOn: f.dependsOn,
        ...(f.options === undefined ? {} : { options: f.options }),
      })),
    },
    fingerprints: { en: "a".repeat(64), hi: "b".repeat(64) },
    notice: {
      version: "order-notice.v1",
      language: "en",
      draft: "",
      title: "Notice",
      sections: [],
      agreement: "I agree",
    },
    simulated: true,
    ...over,
  };
};

describe("form schema 1 and schema 2", () => {
  it("keeps schema 1 byte-compatible and translates it to the same field set", () => {
    const v1 = parseFormDefinition(originalFile.form.definition);
    expect(v1.schema).toBe(1);
    expect(v1).toEqual(originalFile.form.definition);
    const checksum = definitionChecksum(
      "form",
      originalFile.form.key,
      originalFile.form.version,
      v1,
    );
    expect(checksum).toBe(
      definitionChecksum("form", originalFile.form.key, originalFile.form.version, {
        schema: 1,
        inputs: ["birth_date", "birth_time", "birth_place"],
        precisions: ["exact", "approximate"],
        margins: [5, 15, 30, 60],
      }),
    );
    const model1 = toFormModel(v1);
    const model2 = toFormModel(parseFormDefinition(schema2Fixture));
    expect(model1.precisions).toEqual(model2.precisions);
    expect(model1.margins).toEqual(model2.margins);
    expect(model1.relations).toEqual(model2.relations);
    expect(model1.emailEnabled).toBe(model2.emailEnabled);
    expect(model1.fields.map((f) => f.key).sort()).toEqual(model2.fields.map((f) => f.key).sort());
    // Schema 2 preserves its published order, which differs from schema 1.
    expect(model2.fields[0]?.key).toBe("language");
    expect(model1.fields[0]?.key).toBe("relation");
  });

  it("supports restricted self-only, exact-only and no-email schema 2 forms", () => {
    const minimal = changeV2((copy) => {
      copy.fields = copy.fields
        .filter((f) => !["subject_name", "time_margin", "delivery_email", "email"].includes(f.key))
        .map((f) => {
          if (f.key === "relation") return { ...f, options: ["self"] };
          if (f.key === "time_precision") return { ...f, options: ["exact"] };
          return f;
        });
    });
    const parsed = parseFormDefinition(minimal);
    const model = toFormModel(parsed);
    expect(model.relations).toEqual(["self"]);
    expect(model.precisions).toEqual(["exact"]);
    expect(model.margins).toEqual([]);
    expect(model.emailEnabled).toBe(false);
    const plan = parsePlanDefinition(originalFile.plan.definition);
    expect(validateFormForPlan(parsed, plan).schema).toBe(2);
  });

  it("rejects unknown keys, duplicates, invalid types, bad options, missing deps and cycles", () => {
    expect(() => parseFormDefinition({ ...schema2Fixture, schema: 3 })).toThrow();
    expect(() => parseFormDefinition({ ...schema2Fixture, expr: "a + b" })).toThrow();
    expect(() =>
      parseFormDefinition(
        changeV2((copy) => {
          copy.fields[1] = copy.fields[0]!;
        }),
      ),
    ).toThrow(/duplicate/);
    expect(() =>
      parseFormDefinition(
        changeV2((copy) => {
          const field = copy.fields.find((f) => f.key === "phone")!;
          (field as { type: string }).type = "email";
        }),
      ),
    ).toThrow(/type/);
    expect(() =>
      parseFormDefinition(
        changeV2((copy) => {
          const field = copy.fields.find((f) => f.key === "phone")!;
          (field as { destination: string }).destination = "buyer.name";
        }),
      ),
    ).toThrow(/destination/);
    expect(() =>
      parseFormDefinition(
        changeV2((copy) => {
          const field = copy.fields.find((f) => f.key === "phone")!;
          (field as { translationKey: string }).translationKey = "order.email";
        }),
      ),
    ).toThrow(/translationKey/);
    expect(() =>
      parseFormDefinition(
        changeV2((copy) => {
          const field = copy.fields.find((f) => f.key === "time_precision")!;
          (field as unknown as { options: string[] }).options = ["exact", "unknown"];
        }),
      ),
    ).toThrow(/not registered/);
    expect(() =>
      parseFormDefinition(
        changeV2((copy) => {
          const field = copy.fields.find((f) => f.key === "time_margin")!;
          (field as unknown as { options: number[] }).options = [5, 120];
        }),
      ),
    ).toThrow(/not registered/);
    expect(() =>
      parseFormDefinition(
        changeV2((copy) => {
          const field = copy.fields.find((f) => f.key === "buyer_name")!;
          (field as { options?: string[] }).options = ["a"];
        }),
      ),
    ).toThrow(/does not accept options/);
    expect(() =>
      parseFormDefinition(
        changeV2((copy) => {
          const field = copy.fields.find((f) => f.key === "phone")!;
          (field as unknown as { dependsOn: string[] }).dependsOn = ["buyer_name"];
        }),
      ),
    ).toThrow(/not permitted/);
    expect(() =>
      parseFormDefinition(
        changeV2((copy) => {
          const field = copy.fields.find((f) => f.key === "subject_name")!;
          (field as unknown as { dependsOn: string[] }).dependsOn = [];
        }),
      ),
    ).toThrow(/requires/);
  });

  it("rejects impossible conditions and unpaired conditional fields", () => {
    // self-only with subject_name
    expect(() =>
      parseFormDefinition(
        changeV2((copy) => {
          copy.fields = copy.fields.map((f) =>
            f.key === "relation" ? { ...f, options: ["self"] } : f,
          );
        }),
      ),
    ).toThrow(/subject_name/);
    // non-self without subject_name
    expect(() =>
      parseFormDefinition(
        changeV2((copy) => {
          copy.fields = copy.fields.filter((f) => f.key !== "subject_name");
        }),
      ),
    ).toThrow(/subject_name/);
    // exact-only with time_margin
    expect(() =>
      parseFormDefinition(
        changeV2((copy) => {
          copy.fields = copy.fields.map((f) =>
            f.key === "time_precision" ? { ...f, options: ["exact"] } : f,
          );
        }),
      ),
    ).toThrow(/time_margin/);
    // email without delivery_email
    expect(() =>
      parseFormDefinition(
        changeV2((copy) => {
          copy.fields = copy.fields.filter((f) => f.key !== "delivery_email");
        }),
      ),
    ).toThrow(/email/);
    // delivery_email without email
    expect(() =>
      parseFormDefinition(
        changeV2((copy) => {
          copy.fields = copy.fields.filter((f) => f.key !== "email");
        }),
      ),
    ).toThrow(/delivery_email and email/);
  });

  it("has every registered translation key in both English and Hindi", () => {
    const enKeys = new Set(flatKeys(en));
    const hiKeys = new Set(flatKeys(hi));
    for (const key of REGISTERED_FORM_TRANSLATION_KEYS) {
      expect(enKeys.has(key), `en missing ${key}`).toBe(true);
      expect(hiKeys.has(key), `hi missing ${key}`).toBe(true);
    }
    expect(missingFormTranslations(schema2Fixture, enKeys)).toEqual([]);
    expect(missingFormTranslations(schema2Fixture, hiKeys)).toEqual([]);
    expect(missingFormTranslations(schema2Fixture, new Set(["order.phone"]))).not.toEqual([]);
  });
});

describe("shared condition and form helpers", () => {
  it("evaluates conditions identically on server and browser", () => {
    const states = [
      {
        relation: "",
        timePrecision: "",
        emailOffered: false,
        emailOptedIn: false,
        clockAmbiguous: false,
      },
      {
        relation: "self",
        timePrecision: "exact",
        emailOffered: true,
        emailOptedIn: false,
        clockAmbiguous: false,
      },
      {
        relation: "spouse",
        timePrecision: "approximate",
        emailOffered: true,
        emailOptedIn: true,
        clockAmbiguous: true,
      },
      {
        relation: "self",
        timePrecision: "unknown",
        emailOffered: false,
        emailOptedIn: true,
        clockAmbiguous: false,
      },
    ] as const;

    for (const when of FORM_CONDITIONS) {
      for (const state of states) {
        expect(
          isFieldVisible(when, {
            relation: state.relation,
            precision: state.timePrecision,
            emailOffered: state.emailOffered,
            emailCopy: state.emailOptedIn,
            asksClock: state.clockAmbiguous,
          }),
          `${when}`,
        ).toBe(isFormConditionMet(when as FormCondition, state));
      }
    }

    const model = toFormModel(schema2Fixture);
    const visible = evaluateFormVisibility(model, {
      relation: "self",
      timePrecision: "exact",
      emailOffered: false,
      emailOptedIn: false,
      clockAmbiguous: false,
    });
    expect(visible.has("subject_name")).toBe(false);
    expect(visible.has("time_margin")).toBe(false);
    expect(visible.has("clock")).toBe(false);
    expect(visible.has("delivery_email")).toBe(false);
    expect(visible.has("email")).toBe(false);
    expect(visible.has("birth_time")).toBe(true);
  });

  it("clears hidden values, orders error links, and omits unoffered fields in payloads", () => {
    const offer = offerFrom(schema2Fixture, { emailOffered: false });
    const filled = {
      ...emptyForm("en"),
      relation: "self" as const,
      buyerName: "Madeup Buyer",
      subjectName: "Hidden Name",
      phone: "9000000001",
      day: "2",
      month: "1",
      year: "1990",
      precision: "exact" as const,
      birthTime: "03:04",
      margin: "15" as const,
      clock: "second" as const,
      town: { id: "1275339", label: "Mumbai, Maharashtra" },
      emailCopy: true,
      email: "madeup@example.com",
    };

    const cleared = clearHiddenValues(filled, offer, false);
    expect(cleared.subjectName).toBe("");
    expect(cleared.margin).toBe("");
    expect(cleared.clock).toBe("");
    expect(cleared.emailCopy).toBe(false);
    expect(cleared.email).toBe("");
    expect(checkForm(cleared, offer, new Date("2026-12-26T00:00:00Z"))).toEqual({});

    const unknown = clearHiddenValues({ ...cleared, precision: "unknown" }, offer, false);
    expect(unknown.birthTime).toBe("");
    expect(birthBody(unknown).birthTime).toBeUndefined();
    expect(birthBody(unknown).marginMinutes).toBeUndefined();

    const body = toBody(cleared, {
      ref: "0".repeat(32),
      noticeVersion: "order-notice.v1",
      priceMinor: null,
      agreed: true,
      emailOffered: false,
      offer: "a".repeat(64),
    });
    expect(body.offer).toBe("a".repeat(64));
    expect(body.buyer.email).toBeUndefined();
    expect(body.choices.delivery_email).toBeUndefined();
    expect(body.subject.name).toBeUndefined();

    // Error order follows published schema 2 order (language first, agreement last).
    const order = errorFieldOrder(offer);
    expect(order[0]).toBe("language");
    expect(order.at(-1)).toBe("agreement");

    // Agreement key changes whenever notice, price or fingerprint changes.
    const base = agreementKey(offer, "en");
    expect(agreementKey(offer, "hi")).not.toBe(base);
    expect(agreementKey({ ...offer, priceMinor: 19900 }, "en")).not.toBe(base);
    expect(
      agreementKey(
        { ...offer, notice: { ...offer.notice, version: "order-notice.hi.v1", language: "hi" } },
        "en",
      ),
    ).not.toBe(base);
  });
});
