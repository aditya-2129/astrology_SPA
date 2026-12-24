/**
 * Made-up WhatsApp settings and Meta-shaped calls for the local simulator and the tests. Loaded
 * only in simulated mode. Nothing here can reach WhatsApp.
 */
import { createHash, createHmac } from "node:crypto";
import type { AccountRuntime, WhatsAppSettings } from "../runtime.ts";

/** Never in browser files: tests/build.mjs looks for it. */
export const SIMULATED_ACCOUNTS_MARKER = "arthaveda-simulated-accounts";

export function simulatedAccounts(seed: string): Pick<AccountRuntime, "secret" | "whatsapp"> {
  const key = (label: string) =>
    createHash("sha256").update(`${SIMULATED_ACCOUNTS_MARKER}:${label}:${seed}`).digest();
  return {
    secret: key("secret"),
    whatsapp: {
      appSecret: key("app-secret").toString("hex"),
      verifyToken: key("verify-token").toString("hex"),
      phoneNumberId: "100000000000001",
      accountId: "100000000000002",
      // Not a number that can exist in India.
      number: "910000000000",
    },
  };
}

export interface SimulatedMessage {
  readonly text: string;
  /** Digits with the country code. Null for a customer whose username hides the number. */
  readonly from: string | null;
  readonly userId?: string;
  /** Milliseconds. */
  readonly at: number;
  readonly forwarded?: "forwarded" | "frequently_forwarded";
  readonly type?: string;
}

/** The shape in Meta's reference for text messages, read on 24 December 2026. */
export function messageCall(whatsapp: WhatsAppSettings, messages: readonly SimulatedMessage[]) {
  const user = (m: SimulatedMessage) => m.userId ?? `IN.${(m.from ?? "0").padStart(16, "1")}`;
  return {
    object: "whatsapp_business_account",
    entry: [
      {
        id: whatsapp.accountId,
        changes: [
          {
            value: {
              messaging_product: "whatsapp",
              metadata: {
                display_phone_number: whatsapp.number,
                phone_number_id: whatsapp.phoneNumberId,
              },
              contacts: messages.map((m) => ({
                profile: { name: "Madeup Sender" },
                ...(m.from === null ? {} : { wa_id: m.from }),
                user_id: user(m),
              })),
              messages: messages.map((m, i) => ({
                ...(m.from === null ? {} : { from: m.from }),
                from_user_id: user(m),
                id: `wamid.madeup-${m.at}-${i}`,
                timestamp: String(Math.floor(m.at / 1000)),
                type: m.type ?? "text",
                ...((m.type ?? "text") === "text"
                  ? { text: { body: m.text } }
                  : { [m.type!]: { caption: m.text } }),
                ...(m.forwarded ? { context: { [m.forwarded]: true } } : {}),
              })),
            },
            field: "messages",
          },
        ],
      },
    ],
  };
}

export const signBody = (appSecret: string, body: string | Buffer) =>
  `sha256=${createHmac("sha256", appSecret).update(body).digest("hex")}`;
