/**
 * Made-up accounts for the simulated identity service. Passwords, authenticator secrets and
 * recovery codes are derived from a seed, so no credential is ever stored in a file.
 */
import { createHmac } from "node:crypto";
import { base32Encode, totpCode } from "./totp.ts";

export interface SimulatedAccount {
  readonly name: string;
  readonly userId: string;
  /** Null for an ordinary user who is not a member. */
  readonly role: string | null;
  readonly confirmed: boolean;
  readonly enrolled: boolean;
  /** The recorded setup window. */
  readonly grant: "open" | "expired" | "none";
}

function account(
  name: string,
  role: string | null,
  extra: Partial<SimulatedAccount> = {},
): SimulatedAccount {
  return {
    name,
    userId: `sim-${name}`,
    role,
    confirmed: true,
    enrolled: true,
    grant: "none",
    ...extra,
  };
}

export const SIMULATED_ACCOUNTS: readonly SimulatedAccount[] = [
  account("owner", "owner"),
  account("administrator", "administrator"),
  account("content", "content"),
  account("support", "support"),
  account("reviewer", "reviewer"),
  account("analyst", "analyst"),
  // Administrators, because there is only ever one owner.
  account("new-owner", "administrator", { enrolled: false, grant: "open" }),
  account("late-owner", "administrator", { enrolled: false, grant: "expired" }),
  account("unconfirmed", "content", { confirmed: false }),
  account("outsider", null, { enrolled: false }),
];

const derived = (seed: string, label: string) =>
  createHmac("sha256", seed).update(`arthaveda-sim:${label}`).digest();

export const simulatedEmail = (name: string) => `${name}@example.test`;

export const simulatedPassword = (seed: string, name: string) =>
  `sim-${derived(seed, `password:${name}`).toString("base64url").slice(0, 24)}`;

export const simulatedAuthenticatorSecret = (seed: string, userId: string, generation = 0) =>
  base32Encode(derived(seed, `totp:${userId}:${generation}`).subarray(0, 20));

export function simulatedRecoveryCodes(seed: string, userId: string, generation = 0): string[] {
  return Array.from({ length: 6 }, (_, i) =>
    derived(seed, `recovery:${userId}:${generation}:${i}`).toString("hex").slice(0, 10),
  );
}

/** The code an authenticator app would show now for an enrolled account. */
export const simulatedCode = (seed: string, name: string, timeMs = Date.now()) =>
  totpCode(simulatedAuthenticatorSecret(seed, `sim-${name}`), timeMs);
