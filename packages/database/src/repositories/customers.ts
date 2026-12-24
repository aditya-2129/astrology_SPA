/**
 * Rows for one guest order. This file only builds new rows. There is deliberately no way to look
 * a customer up by number, name or email: checkout must not know who ordered before.
 * See docs/phase-05/implementation-plan.md section 7.
 */
import {
  AppError,
  canonicalJson,
  keyedDigest,
  latestEndDate,
  rowIdFrom,
  type FieldCipher,
  type Relation,
  type TimePrecision,
} from "@arthaveda/core";
import type { RowOperation } from "../store/port.ts";

export const GUEST_CHOICES = [
  "data_processing",
  "delivery_whatsapp",
  "delivery_email",
  "profile_saving",
] as const;
export type GuestChoice = (typeof GUEST_CHOICES)[number];

/** Already checked and in one form. See packages/checkout/src/input.ts. */
export interface GuestDetails {
  readonly buyer: { readonly name: string; readonly phone: string; readonly email?: string };
  readonly subject: {
    readonly relation: Relation;
    readonly name: string;
    readonly birthDate: string;
    readonly timePrecision: TimePrecision;
    readonly birthTime?: string;
    readonly place: string;
  };
  /** Only choices that were offered. A missing one was not asked. */
  readonly choices: Readonly<Partial<Record<GuestChoice, boolean>>>;
}

export interface PersonalKeys {
  readonly cipher: FieldCipher;
  /** For digests of numbers and birth details. Never the encryption key. */
  readonly lookupKey: Buffer;
}

/** Fixed by the order's own key, so a repeated submission names the same rows. */
export function guestRowIds(orderKey: string) {
  return {
    orderId: rowIdFrom("ord_", orderKey),
    customerId: rowIdFrom("cus_", `${orderKey}:customer`),
    birthProfileId: rowIdFrom("bpr_", `${orderKey}:birth-profile`),
  };
}

export const phoneLookup = (keys: PersonalKeys, phone: string) =>
  keyedDigest(keys.lookupKey, "phone", phone);

export function buildGuestRows(input: {
  readonly orderKey: string;
  readonly details: GuestDetails;
  readonly languageCode: string;
  readonly noticeVersion: string;
  /** The language the notice was shown in, which can differ from the report. */
  readonly noticeLanguage: string;
  readonly placedAt: string;
  readonly keys: PersonalKeys;
}): RowOperation[] {
  const { details, keys, placedAt, languageCode } = input;
  const { buyer, subject, choices } = details;
  if (choices.data_processing !== true) {
    throw new AppError("invalid", "An order needs the agreement", "agreement_missing");
  }
  const known = subject.timePrecision !== "unknown";
  if (known !== (subject.birthTime !== undefined)) {
    throw new AppError("invalid", "Birth time and precision do not match");
  }
  const { orderId, customerId, birthProfileId } = guestRowIds(input.orderKey);
  const { cipher, lookupKey } = keys;
  const seal = (table: string, rowId: string, column: string, text: string) =>
    cipher.seal({ table, rowId, column }, text);
  const birth = canonicalJson({
    name: subject.name,
    birthDate: subject.birthDate,
    birthTime: subject.birthTime ?? null,
  });
  const retainUntil = latestEndDate(placedAt);

  return [
    {
      kind: "create",
      table: "customers",
      rowId: customerId,
      data: {
        status: "provisional",
        displayNameSealed: seal("customers", customerId, "displayNameSealed", buyer.name),
        phoneSealed: seal("customers", customerId, "phoneSealed", buyer.phone),
        phoneLookup: phoneLookup(keys, buyer.phone),
        // Kept only when the person asked for an email copy.
        ...(buyer.email !== undefined && choices.delivery_email === true
          ? { emailSealed: seal("customers", customerId, "emailSealed", buyer.email) }
          : {}),
        preferredLanguage: languageCode,
        retainUntil,
        rev: 0,
      },
    },
    {
      kind: "create",
      table: "birth_profiles",
      rowId: birthProfileId,
      data: {
        customerId,
        profileGroupId: birthProfileId,
        revision: 1,
        relation: subject.relation,
        subjectSealed: seal("birth_profiles", birthProfileId, "subjectSealed", birth),
        placeSealed: seal("birth_profiles", birthProfileId, "placeSealed", subject.place),
        timePrecision: subject.timePrecision,
        // With the customer ID, equal birth details in two orders do not look equal.
        inputHash: keyedDigest(
          lookupKey,
          "birth",
          canonicalJson([customerId, birth, subject.place, subject.timePrecision]),
        ),
        // Saving has no effect until the number is verified (Phase 06).
        isSaved: false,
        isActive: true,
        retainUntil,
      },
    },
    ...GUEST_CHOICES.flatMap((purpose): RowOperation[] => {
      const decision = choices[purpose];
      if (decision === undefined) return [];
      return [
        {
          kind: "create",
          table: "consents",
          rowId: rowIdFrom("con_", `${input.orderKey}:${purpose}`),
          data: {
            subjectType: "order",
            subjectId: orderId,
            purpose,
            decision: decision ? "granted" : "denied",
            noticeVersion: input.noticeVersion,
            languageCode: input.noticeLanguage,
            source: "web",
            decidedAt: placedAt,
          },
        },
      ];
    }),
  ];
}
