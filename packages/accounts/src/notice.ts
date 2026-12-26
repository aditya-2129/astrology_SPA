/**
 * The account notice, one text for each page language. A released version never changes: a new
 * text gets a new version and keeps the old one. A test holds the checksums. Both are drafts.
 */
import type { PageLanguage } from "@arthaveda/core";
import type { Notice } from "@arthaveda/checkout/contract";

const ENGLISH: Notice = Object.freeze({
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

const HINDI: Notice = Object.freeze({
  version: "account-notice.hi.v1",
  language: "hi",
  draft:
    "मसौदा। इस पाठ की जाँच मालिक और वकील को अभी करनी है। [कोष्ठक] में लिखे शब्दों की जगह जानकारी भरी जानी बाकी है।",
  title: "अकाउंट बनाने से पहले",
  sections: [
    {
      heading: "हम क्या रखते हैं",
      text: "आपका मोबाइल नंबर, एन्क्रिप्ट करके, और आपने कब साइन इन किया। हर ब्राउज़र का एक छोटा नाम, जैसे “Android पर Chrome”। वे ऑर्डर जो आप खुद जोड़ते हैं।",
    },
    {
      heading: "किसलिए",
      text: "ताकि आप अपना अकाउंट और अपने ऑर्डर खोल सकें। हम इस जानकारी का इस्तेमाल विज्ञापन के लिए नहीं करते और इसे बेचते नहीं हैं।",
    },
    {
      heading: "WhatsApp",
      text: "आपका संदेश Meta की सेवा WhatsApp से होकर आता है। हम सिर्फ़ कोड, भेजने वाला नंबर, WhatsApp की यूज़र ID और समय पढ़ते हैं। हम संदेश का पाठ नहीं रखते।",
    },
    {
      heading: "हम इसे कब तक रखते हैं",
      text: "जब तक आप अकाउंट डिलीट न करें, या आपके आखिरी साइन इन के [24] महीने बाद तक। खत्म हो चुके साइन इन की जानकारी [30] दिन बाद मिटा दी जाती है।",
    },
    {
      heading: "यह जानकारी और किसके पास जाती है",
      text: "हमारी होस्टिंग कंपनी इसे [सिंगापुर: शुरू करने से पहले पक्का करें] में रखती है।",
    },
    {
      heading: "आपके विकल्प",
      text: "आप अकाउंट के पेज पर जाकर उसे कभी भी डिलीट कर सकते हैं। बाकी किसी भी बात के लिए यहाँ संपर्क करें: [सहायता संपर्क]। आप भारत के डेटा संरक्षण बोर्ड से शिकायत भी कर सकते हैं [शब्द और लिंक पक्के करें]।",
    },
  ],
  agreement: "मैंने यह पढ़ लिया है। इस नंबर से अकाउंट बनाएँ।",
});

export const ACCOUNT_NOTICES: Readonly<Record<PageLanguage, Notice>> = Object.freeze({
  en: ENGLISH,
  hi: HINDI,
});

/** The notice that a page really showed. Null for a version that is no longer in use. */
export const accountNotice = (version: string): Notice | null =>
  Object.values(ACCOUNT_NOTICES).find((notice) => notice.version === version) ?? null;
