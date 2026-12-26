/**
 * The order notice, one text for each page language. A released version never changes: a new text
 * gets a new version and keeps the old one. A test holds the checksums. Phase 14 moves the texts
 * without renaming versions. Both are drafts: the owner and a lawyer still have to approve them.
 */
import type { PageLanguage } from "@arthaveda/core";
import type { Notice } from "./contract.ts";

const ENGLISH: Notice = Object.freeze({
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

const HINDI: Notice = Object.freeze({
  version: "order-notice.hi.v1",
  language: "hi",
  draft:
    "मसौदा। इस पाठ की जाँच मालिक और वकील को अभी करनी है। [कोष्ठक] में लिखे शब्दों की जगह जानकारी भरी जानी बाकी है।",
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
      heading: "आपके विकल्प",
      text: "WhatsApp, ईमेल और जन्म की जानकारी सहेजना, ये तीनों आपकी मर्ज़ी पर हैं। काम शुरू होने से पहले आप अपने ऑर्डर के पेज से ऑर्डर रद्द कर सकते हैं, और तब आपकी जानकारी मिटा दी जाती है। बाकी किसी भी बात के लिए, जिसमें अपनी जानकारी देखना, ठीक कराना या अपनी सहमति वापस लेना भी शामिल है, यहाँ संपर्क करें: [सहायता संपर्क]। आप भारत के डेटा संरक्षण बोर्ड से शिकायत भी कर सकते हैं [शब्द और लिंक पक्के करें]।",
    },
  ],
  agreement:
    "मैंने यह पढ़ लिया है। इस ऑर्डर को तैयार करने और पहुँचाने के लिए इस जानकारी का इस्तेमाल करें। अगर रिपोर्ट किसी और के बारे में है, तो उनकी उम्र 18 साल या उससे ज़्यादा है और उन्होंने इसके लिए सहमति दी है।",
});

export const ORDER_NOTICES: Readonly<Record<PageLanguage, Notice>> = Object.freeze({
  en: ENGLISH,
  hi: HINDI,
});

/** The notice that a page really showed. Null for a version that is no longer in use. */
export const orderNotice = (version: string): Notice | null =>
  Object.values(ORDER_NOTICES).find((notice) => notice.version === version) ?? null;
