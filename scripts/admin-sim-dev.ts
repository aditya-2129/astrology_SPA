/**
 * Opens the admin area, the order form and customer sign-in on this computer with made-up data only.
 *
 * node scripts/admin-sim-dev.ts
 */
import { spawn, spawnSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { LOCAL_SIM_SEED } from "./admin-sim-seed.ts";

const state = resolve("dist/admin-sim-state.json");
mkdirSync(resolve("dist"), { recursive: true });

// The simulator refuses to run next to a real setting, so blank any this computer has.
const env: NodeJS.ProcessEnv = { ...process.env };
for (const name of Object.keys(env)) {
  if (name.startsWith("APPWRITE_") || name.startsWith("ARTHAVEDA_INFRA_")) env[name] = "";
}
env.ARTHAVEDA_SIM_WORKERS = "1";
env.NODE_OPTIONS =
  (env.NODE_OPTIONS ?? "") + " --import=" + new URL("./simulated-workers.ts", import.meta.url).href;
env.ARTHAVEDA_ADMIN_IDENTITY = "simulated";
env.ARTHAVEDA_SITE = "simulated";
env.ARTHAVEDA_CHECKOUT = "simulated";
env.ARTHAVEDA_ACCOUNTS = "simulated";
env.ARTHAVEDA_ADMIN_SIM_SEED = LOCAL_SIM_SEED;
env.ARTHAVEDA_ADMIN_SIM_STATE = state;

const prepared = spawnSync(process.execPath, ["scripts/admin-sim-state.ts", state], {
  env,
  stdio: "inherit",
});
if (prepared.status !== 0) process.exit(prepared.status ?? 1);

console.log("Admin (made-up accounts): open /admin on the address shown below.");
console.log("Website with the draft texts: open / or /hi");
console.log("Order form (made-up details): open /order/syn-dhan-yog");
console.log("Customer sign-in (made-up numbers): open /sign-in");
console.log('  then: node scripts/whatsapp-sim.ts --from 9000000001 --text "CODE" --port PORT');
console.log("Admin sign-in details: node scripts/admin-sim-code.ts owner --sign-in");
spawn("npm run dev", { env, stdio: "inherit", shell: true }).on("exit", (code) =>
  process.exit(code ?? 0),
);
