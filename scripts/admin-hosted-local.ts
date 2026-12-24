/**
 * Runs the built admin app on this computer only, against the hosted Appwrite project, so sign-in
 * can be checked without publishing a site. An operator tool: the product never imports it.
 *
 * node scripts/admin-hosted-local.ts --hosted --project <project id>
 *
 * It does here what Appwrite does for a real site: it adds the server key and the visitor's
 * address to each request, after removing any the caller sent. The app keeps every rule it has.
 * See docs/phase-04/implementation-plan.md section 16 for what this does and does not prove.
 */
import { resolve } from "node:path";
import {
  Refusal,
  checkTypedKey,
  readTarget,
  startLocalAdmin,
} from "./admin-hosted-local-server.ts";

/** Reads the key without showing it. Only a person at a terminal can give one. */
function askForKey(): Promise<string> {
  const input = process.stdin;
  if (!input.isTTY) throw new Refusal("The key has to be typed in a terminal window.");
  process.stdout.write("Paste the short-lived key (nothing is shown), then press Enter: ");
  input.setRawMode(true);
  input.setEncoding("utf8");
  return new Promise((done, fail) => {
    let typed = "";
    const finish = (run: () => void) => {
      input.off("data", read);
      input.setRawMode(false);
      input.pause();
      process.stdout.write("\n");
      run();
    };
    const read = (chunk: string) => {
      for (const char of chunk) {
        if (char === "\u0003") return finish(() => fail(new Refusal("Stopped.")));
        if (char === "\r" || char === "\n") return finish(() => done(typed.trim()));
        typed = char === "\b" || char === "\u007f" ? typed.slice(0, -1) : typed + char;
      }
    };
    input.on("data", read);
    input.resume();
  });
}

async function main(): Promise<void> {
  const target = readTarget(process.argv.slice(2), process.env);
  const key = checkTypedKey(await askForKey(), process.env.ARTHAVEDA_INFRA_API_KEY);
  const running = await startLocalAdmin({ root: resolve(import.meta.dirname, ".."), target, key });
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
    process.on(signal, () => void running.stop());
  }
  console.log(`Open ${running.origin}/admin on this computer. Nobody else can reach it.`);
  console.log("Any other address printed above is the app's inner one and does not open admin.");
  console.log("It stops by itself after 60 minutes. Press Ctrl+C to stop it now.");
  console.log("Afterwards, delete the short-lived key in the Appwrite Console.");
  await running.stopped;
  console.log("Stopped.");
}

main().catch((error: unknown) => {
  // Any other error could carry a request, and so the key.
  console.error(error instanceof Refusal ? error.message : "It could not be started.");
  process.exitCode = 1;
});
