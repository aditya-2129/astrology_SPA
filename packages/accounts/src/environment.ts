/**
 * Customer accounts are closed unless configuration is complete and valid. Reads the process
 * environment only, never a file. See docs/phase-06/implementation-plan.md section 9.
 */
import { resolveTown } from "@arthaveda/checkout";
import { scopedStore } from "@arthaveda/database";
import { createOrderConsentReader } from "./services/profiles.ts";
import {
  checkoutRuntimeFrom,
  readCheckoutSettings,
  type CheckoutEnvironment,
  type CheckoutSettings,
} from "@arthaveda/checkout";
import { createLogger, readKey, type Logger } from "@arthaveda/core";
import type { AccountRuntime, WhatsAppSettings } from "./runtime.ts";

type OpenCheckout = Exclude<CheckoutSettings, { mode: "off" }>;
export type AccountSettings =
  | { readonly mode: "off"; readonly code: string | null }
  | { readonly mode: "simulated"; readonly checkout: OpenCheckout; readonly seed: string }
  | {
      readonly mode: "appwrite";
      readonly checkout: OpenCheckout;
      readonly secret: Buffer;
      readonly whatsapp: WhatsAppSettings;
    };

const off = (code: string | null): AccountSettings => ({ mode: "off", code });

export function readAccountSettings(env: CheckoutEnvironment, headers: Headers): AccountSettings {
  const mode = env.ARTHAVEDA_ACCOUNTS || "off";
  if (mode === "off") return off(null);
  if (mode !== "simulated" && mode !== "appwrite") return off("accounts_mode_unknown");
  // The same keys, refusals and address rules as guest orders, whether or not those are open.
  const checkout = readCheckoutSettings({ ...env, ARTHAVEDA_CHECKOUT: mode }, headers);
  if (checkout.mode === "off") return off(checkout.code ?? "accounts_base");
  if (checkout.mode === "simulated") return { mode: "simulated", checkout, seed: checkout.seed };

  const secret = readKey(env.ARTHAVEDA_ACCOUNT_SECRET);
  if (!secret) return off("accounts_secret");
  const others = [...checkout.dataKeys.values(), checkout.lookupKey, checkout.guestSecret];
  if (others.some((k) => k.equals(secret))) return off("accounts_keys_repeated");

  const read = (name: string, pattern: RegExp) => {
    const value = env[`ARTHAVEDA_WHATSAPP_${name}`] ?? "";
    return pattern.test(value) ? value : null;
  };
  const whatsapp = {
    appSecret: read("APP_SECRET", /^[0-9a-f]{32,128}$/),
    verifyToken: read("VERIFY_TOKEN", /^[A-Za-z0-9_-]{32,128}$/),
    phoneNumberId: read("PHONE_NUMBER_ID", /^\d{5,32}$/),
    accountId: read("ACCOUNT_ID", /^\d{5,32}$/),
    number: read("NUMBER", /^[1-9]\d{7,14}$/),
  };
  if (Object.values(whatsapp).some((value) => value === null)) return off("accounts_whatsapp");
  if (whatsapp.appSecret === whatsapp.verifyToken) return off("accounts_keys_repeated");
  return { mode: "appwrite", checkout, secret, whatsapp: whatsapp as WhatsAppSettings };
}

/** Null means sign-in is closed. Guest orders and the rest of the website keep working. */
export async function resolveAccountRuntime(
  env: CheckoutEnvironment,
  headers: Headers,
  logger: Logger = createLogger(),
): Promise<AccountRuntime | null> {
  const report = (code: string) =>
    logger.write({ time: new Date().toISOString(), level: "error", event: "accounts", code });
  try {
    const settings = readAccountSettings(env, headers);
    if (settings.mode === "off") {
      if (settings.code) report(settings.code);
      return null;
    }
    const checkout = await checkoutRuntimeFrom(settings.checkout, logger);
    if (settings.mode === "appwrite") {
      return { checkout, secret: settings.secret, whatsapp: settings.whatsapp };
    }
    // Loaded in this branch only.
    const { simulatedAccounts } = await import("./simulated/whatsapp.ts");
    return {
      checkout,
      ...simulatedAccounts(settings.seed),
      resolveTown,
      readOrderConsents: createOrderConsentReader(scopedStore(checkout.store, "consent_reader")),
      reuseNoticeVersions: ["order-notice.v2", "order-notice.hi.v2"],
    };
  } catch {
    report("accounts_setup_failed");
    return null;
  }
}
