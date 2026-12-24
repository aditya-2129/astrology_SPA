/**
 * Prints the current authenticator code of one simulated account, for checking by hand.
 * `--sign-in` also prints its made-up email and password. Nothing real is involved.
 *
 * node scripts/admin-sim-code.ts owner [--sign-in]
 *
 * Set ARTHAVEDA_ADMIN_SIM_SEED only if the app was started with another seed.
 */
import {
  SIMULATED_ACCOUNTS,
  simulatedCode,
  simulatedEmail,
  simulatedPassword,
} from "@arthaveda/admin/simulated-accounts";
import { LOCAL_SIM_SEED } from "./admin-sim-seed.ts";

const [name, option] = process.argv.slice(2);
const seed = process.env.ARTHAVEDA_ADMIN_SIM_SEED || LOCAL_SIM_SEED;
const account = SIMULATED_ACCOUNTS.find((a) => a.name === name);
if (seed.length < 16 || !account) {
  console.error(
    `Set ARTHAVEDA_ADMIN_SIM_SEED and name one of: ${SIMULATED_ACCOUNTS.map((a) => a.name).join(", ")}`,
  );
  process.exit(1);
}
if (option === "--sign-in") {
  console.log(`email: ${simulatedEmail(account.name)}`);
  console.log(`password: ${simulatedPassword(seed, account.name)}`);
}
console.log(
  account.enrolled ? `code: ${simulatedCode(seed, account.name)}` : "This account is not enrolled.",
);
