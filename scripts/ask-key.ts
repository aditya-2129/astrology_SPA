/** Used by the operator tools that work on the hosted project. */
import { Refusal } from "./admin-hosted-local-server.ts";

/** Reads the key without showing it. Only a person at a terminal can give one. */
export function askForKey(): Promise<string> {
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
