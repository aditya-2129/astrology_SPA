/**
 * The order notice. A released version never changes: a new text gets a new version and keeps the
 * old one. A test holds the checksum. Phase 14 moves the text without renaming versions.
 */
import type { Notice } from "./contract.ts";

export const ORDER_NOTICE: Notice = Object.freeze({
  version: "order-notice.v1",
  language: "en",
  draft:
    "DRAFT. The owner and a lawyer still have to check this text. Words in [brackets] are missing information.",
  title: "Before you order",
  sections: [
    { heading: "Who we are", text: "ArthaVeda, run by [legal name and address]." },
    {
      heading: "What we collect",
      text: "Your name and mobile number. Your email, only if you ask for an email copy. The name, date, time and place of birth of the person the report is about, and how they are related to you.",
    },
    {
      heading: "Why",
      text: "To prepare this report, deliver it and help you with this order. We do not use these details for advertising and we do not sell them.",
    },
    {
      heading: "A customer record is created",
      text: "When you order, we create a record for this order. It is not an account and needs no password. Typing a mobile number never shows earlier orders, to you or to anyone else.",
    },
    {
      heading: "If the report is about someone else",
      text: "They must be 18 or older. Order only if they agreed that you may share their details.",
    },
    {
      heading: "Who else handles the details",
      text: "Our hosting provider stores them, encrypted, in [Singapore: confirm before launch]. [List the calculation and messaging services before they are switched on.]",
    },
    {
      heading: "How long we keep them",
      text: "Contact and birth details and the report are deleted [180] days after the order is finished. An order record without your name, number or birth details is kept for [12] months. A record of your choices is kept for [3 years].",
    },
    {
      heading: "Your choices",
      text: "WhatsApp, email and saving the birth details are optional. You can cancel from your order page before work starts, and your details are then deleted. For anything else, including seeing or correcting your details or withdrawing your agreement, contact [support contact]. You may also complain to the Data Protection Board of India [confirm wording and link].",
    },
  ],
  agreement:
    "I have read this. Use these details to prepare and deliver this order. If the report is about someone else, they are 18 or older and agreed to this.",
});
