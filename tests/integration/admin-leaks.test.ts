/** E-03, server side: canaries must not appear in logs, errors, audit rows or other answers. */
import { describe, expect, it } from "vitest";
import { simulatedPassword, simulatedRecoveryCodes } from "@arthaveda/admin/simulated-accounts";
import { totpCode } from "../../packages/admin/src/simulated/totp.ts";
import { Browser, SEED, adminFixture, type Answer } from "./admin-fixture.ts";

describe("secrets stay out of everything", () => {
  it("leaves no password, code, key, recovery code, session secret or email behind", async () => {
    const f = await adminFixture();
    const answers: Answer[] = [];
    const canaries = new Set<string>(["@example.test", SEED]);
    const note = async (run: Promise<Answer>) => {
      const answer = await run;
      answers.push(answer);
      return answer;
    };
    const browser = new Browser(f);
    canaries.add(simulatedPassword(SEED, "new-owner"));
    await note(browser.password("new-owner"));
    canaries.add([...f.identity.sessions.keys()][0]!);
    const started = (await browser.call("POST enrolment/start")).data;
    canaries.add(started.setupKey);
    const first = totpCode(started.setupKey, f.clock.nowMs());
    await note(browser.call("POST enrolment/confirm", { body: { code: first } }));
    f.clock.advanceSeconds(30);
    const second = totpCode(started.setupKey, f.clock.nowMs());
    await note(browser.verify(second));
    const codes: string[] = (await browser.call("POST recovery-codes")).data.codes;
    for (const code of codes) canaries.add(code);
    await note(browser.call("GET me"));
    await note(browser.call("GET overview"));
    await note(browser.call("GET audit"));
    await note(browser.call("GET members"));
    await note(browser.verify("999999"));
    for (const cookie of browser.cookies.values()) canaries.add(cookie);
    for (const code of simulatedRecoveryCodes(SEED, "sim-owner")) canaries.add(code);

    // Failures that carry provider or store detail.
    f.identity.fault = "unreachable";
    await note(browser.call("GET me"));
    await note(new Browser(f).password("owner"));
    f.identity.fault = null;

    const kept =
      f.logs.join("\n") +
      JSON.stringify(f.store.snapshot()) +
      answers.map((a) => JSON.stringify(a.body)).join("\n");
    for (const canary of canaries) expect(kept.includes(canary), canary.slice(0, 6)).toBe(false);
    // Six-digit codes: checked in logs and answers, where nothing else is numeric.
    for (const code of [first, second]) {
      expect(f.logs.join()).not.toContain(code);
      expect(answers.map((a) => JSON.stringify(a.data ?? "")).join()).not.toContain(code);
    }
    expect(answers.every((a) => a.headers.get("cache-control") === "private, no-store")).toBe(true);
  });
});
