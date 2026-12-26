/**
 * Phase 15 draft `order-notice` v2 versions (English and Hindi) covering explicit self-profile
 * reuse from an eligible linked completed order. Kept separate from `content/site/pages.*.json`
 * and `tests/fixtures/first-notices.ts` so older v1 notices remain immutable.
 *
 * Not approved for customers; for local Phase 15 testing and owner review only.
 */
import type { NoticeDefinition, PageLanguage } from "@arthaveda/core";

export const DRAFT_REUSE_NOTICE_VERSIONS = Object.freeze([
  "order-notice.v2",
  "order-notice.hi.v2",
] as const);

const ORDER_NOTICE_REUSE_EN: NoticeDefinition = Object.freeze({
  schema: 1,
  kind: "notice",
  draft:
    "DRAFT v2 for local testing only. The owner and a lawyer still have to check this text. Words in [brackets] are missing information.",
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
      heading: "Reusing your own details",
      text: "Only if you tick the optional saving choice, add this completed order to your signed-in account, and the report is for yourself, you may reuse your own birth details to prefill a new order form during the order's retention period. Contact details and past agreements are never copied. Every new order needs fresh consent.",
    },
    {
      heading: "Your choices",
      text: "WhatsApp, email and saving your own birth details for reuse are optional. Removing the order from your account, cancelling before work starts, or withdrawing your agreement stops further reuse. For anything else, contact [support contact]. You may also complain to the Data Protection Board of India [confirm wording and link].",
    },
  ],
  agreement:
    "I have read this. Use these details to prepare and deliver this order. If the report is about someone else, they are 18 or older and agreed to this.",
});

const ORDER_NOTICE_REUSE_HI: NoticeDefinition = Object.freeze({
  schema: 1,
  kind: "notice",
  draft:
    "मसौदा v2, केवल स्थानीय जाँच के लिए। इस पाठ की जाँच मालिक और वकील को अभी करनी है। [कोष्ठक] में लिखे शब्दों की जगह जानकारी भरी जानी बाकी है।",
  title: "ऑर्डर करने से पहले",
  sections: [
    { heading: "हम कौन हैं", text: "ArthaVeda, संचालक: [कानूनी नाम और पता]।" },
    {
      heading: "हम कौन-सी जानकारी लेते हैं",
      text: "आपका नाम और मोबाइल नंबर। आपका ईमेल, सिर्फ़ तब जब आप ईमेल पर कॉपी माँगें। जिस व्यक्ति के बारे में रिपोर्ट है, उनका नाम, जन्म की तारीख, समय और स्थान, और उनसे आपका रिश्ता।",
    },
    {
      heading: "किसलिए",
      text: "यह रिपोर्ट तैयार करने, आप तक पहुँचाने और इस ऑर्डर में आपकी मदद करने के लिए। हम इस जानकारी का इस्तेमाल विज्ञापन के लिए नहीं करते और इसे बेचते नहीं हैं।",
    },
    {
      heading: "ग्राहक का एक रिकॉर्ड बनता है",
      text: "जब आप ऑर्डर करते हैं, तब हम इस ऑर्डर का एक रिकॉर्ड बनाते हैं। यह अकाउंट नहीं है और इसके लिए पासवर्ड नहीं चाहिए। मोबाइल नंबर लिखने से पुराने ऑर्डर कभी नहीं दिखते, न आपको, न किसी और को।",
    },
    {
      heading: "अगर रिपोर्ट किसी और के बारे में है",
      text: "उनकी उम्र 18 साल या उससे ज़्यादा होनी चाहिए। ऑर्डर तभी करें जब उन्होंने अपनी जानकारी हमें देने की सहमति आपको दी हो।",
    },
    {
      heading: "यह जानकारी और किसके पास जाती है",
      text: "हमारी होस्टिंग कंपनी इसे एन्क्रिप्ट करके [सिंगापुर: शुरू करने से पहले पक्का करें] में रखती है। [गणना और संदेश भेजने वाली सेवाओं के नाम उन्हें चालू करने से पहले यहाँ लिखें।]",
    },
    {
      heading: "हम इसे कब तक रखते हैं",
      text: "संपर्क और जन्म की जानकारी और रिपोर्ट, ऑर्डर पूरा होने के [180] दिन बाद मिटा दी जाती हैं। ऑर्डर का रिकॉर्ड, जिसमें आपका नाम, नंबर या जन्म की जानकारी नहीं होती, [12] महीने रखा जाता है। आपने जो चुना, उसका रिकॉर्ड [3 साल] रखा जाता है।",
    },
    {
      heading: "अपनी जानकारी दोबारा भरना",
      text: "सिर्फ़ तब जब आप जानकारी सहेजने का वैकल्पिक चुनाव चुनते हैं, इस पूरे हुए ऑर्डर को अपने साइन इन किए गए अकाउंट में जोड़ते हैं, और रिपोर्ट आपके अपने लिए है, आप इसकी रखरखाव अवधि के दौरान नए ऑर्डर फ़ॉर्म में अपनी जन्म की जानकारी दोबारा भर सकते हैं। संपर्क जानकारी और पुरानी सहमतियाँ कभी कॉपी नहीं होतीं। हर नए ऑर्डर के लिए नई सहमति ज़रूरी है।",
    },
    {
      heading: "आपके विकल्प",
      text: "WhatsApp, ईमेल और दोबारा भरने के लिए अपनी जन्म की जानकारी सहेजना, ये तीनों आपकी मर्ज़ी पर हैं। अकाउंट से ऑर्डर हटाने, काम शुरू होने से पहले रद्द करने, या सहमति वापस लेने पर आगे दोबारा इस्तेमाल बंद हो जाता है। बाकी किसी भी बात के लिए यहाँ संपर्क करें: [सहायता संपर्क]। आप भारत के डेटा संरक्षण बोर्ड से शिकायत भी कर सकते हैं [शब्द और लिंक पक्के करें]।",
    },
  ],
  agreement:
    "मैंने यह पढ़ लिया है। इस ऑर्डर को तैयार करने और पहुँचाने के लिए इस जानकारी का इस्तेमाल करें। अगर रिपोर्ट किसी और के बारे में है, तो उनकी उम्र 18 साल या उससे ज़्यादा है और उन्होंने इसके लिए सहमति दी है।",
});

export const ORDER_NOTICE_REUSE_DRAFT: Readonly<Record<PageLanguage, NoticeDefinition>> =
  Object.freeze({
    en: ORDER_NOTICE_REUSE_EN,
    hi: ORDER_NOTICE_REUSE_HI,
  });
