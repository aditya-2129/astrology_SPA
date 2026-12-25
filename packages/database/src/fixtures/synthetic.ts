import {
  canonicalJson,
  digestCanonical,
  placeAt,
  rowIdFrom,
  type BirthPlace,
  type BirthTown,
  type ClockChoice,
  type DefinitionPins,
  type TimeMargin,
  type TimePrecision,
} from "@arthaveda/core";
import type { PersonalKeys } from "../repositories/birth-details.ts";
import { buildGuestRows, guestRowIds } from "../repositories/customers.ts";
import type { CreateOrderWithJobInput } from "../repositories/orders.ts";
import type { ContentPin } from "../repositories/content.ts";
import type { RowData } from "../store/port.ts";

export const SYNTHETIC_SUBJECT_NAME = "Synthetic Subject";
export const SYNTHETIC_PRODUCT_ID = "syn-product-dhan-yog";
export const SYNTHETIC_PRODUCT_VERSION_ID = "syn-version-dhan-yog-v1";
export const SYNTHETIC_COUNTER_KEY = "synthetic_ops:2026-12";
export const SYNTHETIC_COUNTER_ID = rowIdFrom("ctr_", SYNTHETIC_COUNTER_KEY);

export const SYNTHETIC_PRODUCT: { readonly rowId: string; readonly data: RowData } = {
  rowId: SYNTHETIC_PRODUCT_ID,
  data: {
    slug: "syn-dhan-yog",
    sku: "SYN-DHAN-YOG",
    kind: "birth_report",
    status: "active",
    publishedVersionId: SYNTHETIC_PRODUCT_VERSION_ID,
    sortOrder: 0,
    rev: 0,
  },
};

const VERSION_DEFINITION = {
  label: SYNTHETIC_SUBJECT_NAME,
  isSynthetic: true,
  kind: "birth_report",
};

export const SYNTHETIC_PRODUCT_VERSION: { readonly rowId: string; readonly data: RowData } = {
  rowId: SYNTHETIC_PRODUCT_VERSION_ID,
  data: {
    productId: SYNTHETIC_PRODUCT_ID,
    version: 1,
    status: "published",
    definitionJson: canonicalJson(VERSION_DEFINITION),
    priceMinor: 0,
    currency: "INR",
    languageCodes: ["en"],
    checksum: digestCanonical({
      productId: SYNTHETIC_PRODUCT_ID,
      version: 1,
      priceMinor: 0,
      currency: "INR",
      languageCodes: ["en"],
      definition: VERSION_DEFINITION,
    }),
    rev: 0,
  },
};

export const SYNTHETIC_COUNTER: { readonly rowId: string; readonly data: RowData } = {
  rowId: SYNTHETIC_COUNTER_ID,
  data: {
    counterKey: SYNTHETIC_COUNTER_KEY,
    metric: "synthetic_ops",
    unit: "count",
    periodStart: "2026-12-01T00:00:00.000Z",
    periodEnd: "2026-12-31T23:59:59.000Z",
    hardLimit: 100,
    consumed: 0,
  },
};

/**
 * Legacy Phase 02 queue fixture. Its snapshot carries a constant synthetic label
 * and no configuration pins. The shape is kept so that stored rows with fixed
 * idempotency keys still replay. Configured orders never write this shape.
 */
export function buildSyntheticOrderInput(
  idempotencyKey = "syn-idempotency-key-0001",
  overrides: Partial<CreateOrderWithJobInput> = {},
): CreateOrderWithJobInput {
  return {
    idempotencyKey,
    productId: SYNTHETIC_PRODUCT_ID,
    productVersionId: SYNTHETIC_PRODUCT_VERSION_ID,
    languageCode: "en",
    priceMinor: 0,
    currency: "INR",
    snapshot: {
      productId: SYNTHETIC_PRODUCT_ID,
      productVersionId: SYNTHETIC_PRODUCT_VERSION_ID,
      subjectLabel: SYNTHETIC_SUBJECT_NAME,
      isSynthetic: true,
    },
    jobKind: "synthetic_report",
    isSynthetic: true,
    ...overrides,
  };
}

/** Made up. It belongs to nobody. */
export interface MadeUpBirth {
  readonly birthDate: string;
  readonly birthTime: string | null;
  readonly precision?: TimePrecision;
  readonly marginMinutes?: TimeMargin;
  readonly town: BirthTown;
  readonly clock?: ClockChoice;
  /** For tests of damaged and older details. */
  readonly place?: Partial<BirthPlace>;
}

/** The same order with sealed details, as the website saves them. */
export function buildSyntheticBirthOrderInput(
  keys: PersonalKeys,
  idempotencyKey: string,
  birth: MadeUpBirth,
  /** The release and the definitions, as a real order would keep them. */
  more: {
    readonly content?: ContentPin;
    readonly definitions?: DefinitionPins;
    readonly languageCode?: string;
  } = {},
): CreateOrderWithJobInput {
  const { birthDate, birthTime, marginMinutes, clock, town } = birth;
  const found = placeAt(town, {
    birthDate,
    birthTime,
    marginMinutes: marginMinutes ?? null,
    ...(clock ? { clock } : {}),
  });
  if (found.kind !== "found") throw new Error("This made-up time needs a choice");
  const { customerId, birthProfileId } = guestRowIds(idempotencyKey);
  const { content, definitions, languageCode = "en" } = more;
  const pins = { ...(content ? { content } : {}), ...(definitions ? { definitions } : {}) };
  const plain = buildSyntheticOrderInput(idempotencyKey);
  return buildSyntheticOrderInput(idempotencyKey, {
    languageCode,
    snapshot: { ...plain.snapshot, ...pins },
    related: {
      customerId,
      birthProfileId,
      rows: (placedAt) =>
        buildGuestRows({
          orderKey: idempotencyKey,
          details: {
            buyer: { name: SYNTHETIC_SUBJECT_NAME, phone: "+919000000001" },
            subject: {
              relation: "self",
              name: SYNTHETIC_SUBJECT_NAME,
              birthDate,
              timePrecision: birth.precision ?? (birthTime === null ? "unknown" : "exact"),
              ...(birthTime === null ? {} : { birthTime }),
              ...(marginMinutes ? { marginMinutes } : {}),
              place: { ...found.place, ...birth.place },
            },
            choices: { data_processing: true },
          },
          languageCode: "en",
          noticeVersion: "order-notice.v1",
          noticeLanguage: "en",
          placedAt,
          keys,
        }),
    },
  });
}
