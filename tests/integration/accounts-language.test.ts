/** The account in Hindi: the message to send, the notice that is kept, and the way through. */
import { expect, it } from "vitest";
import { ACCOUNT_NOTICES } from "@arthaveda/accounts";
import { Customer, accountsFixture } from "./accounts-fixture.ts";

it("signs in with the Hindi message and keeps the Hindi notice", async () => {
  const f = await accountsFixture();
  const customer = new Customer(f);
  customer.cookies.set("av_lang", "hi");
  await customer.verified();
  expect(customer.text).toContain("मेरा कोड:");
  const { version } = ACCOUNT_NOTICES.hi;
  const made = await customer.on("POST signin/finish", {
    choice: "new",
    noticeVersion: version,
    agree: true,
  });
  expect(made.data.next).toBe("recovery_code");
  const notices = () => f.rows("consents").map((row) => [row.noticeVersion, row.languageCode]);
  expect(notices()).toEqual([[version, "hi"]]);
});

it("refuses a notice that does not exist", async () => {
  const f = await accountsFixture();
  const customer = await new Customer(f).verified();
  const answer = await customer.on("POST signin/finish", {
    choice: "new",
    noticeVersion: "account-notice.ta.v1",
    agree: true,
  });
  expect(answer.code).toBe("notice_changed");
  expect(f.rows("consents")).toEqual([]);
});
