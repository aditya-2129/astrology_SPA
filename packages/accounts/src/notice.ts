/**
 * The account notice. A released version never changes: a new text gets a new version and keeps
 * the old one. A test holds the checksum.
 */
import type { Notice } from "@arthaveda/checkout/contract";

export const ACCOUNT_NOTICE: Notice = Object.freeze({
  version: "account-notice.v1",
  language: "en",
  draft:
    "DRAFT. The owner and a lawyer still have to check this text. Words in [brackets] are missing information.",
  title: "Before you create an account",
  sections: [
    {
      heading: "What we keep",
      text: 'Your mobile number, encrypted, and when you signed in. For each browser a short name such as "Chrome on Android". Orders you add yourself.',
    },
    {
      heading: "Why",
      text: "To let you open your account and your orders. We do not use these details for advertising and we do not sell them.",
    },
    {
      heading: "WhatsApp",
      text: "Your message goes through WhatsApp, a service of Meta. We read only the code, the number it came from, WhatsApp's user ID and the time. We keep no message text.",
    },
    {
      heading: "How long we keep it",
      text: "Until you delete the account, or [24] months after your last sign-in. Ended sign-ins are emptied after [30] days.",
    },
    {
      heading: "Who else handles it",
      text: "Our hosting provider stores it in [Singapore: confirm before launch].",
    },
    {
      heading: "Your choices",
      text: "You can delete the account on its page at any time. For anything else, contact [support contact]. You may also complain to the Data Protection Board of India [confirm wording and link].",
    },
  ],
  agreement: "I have read this. Create an account with this number.",
});
