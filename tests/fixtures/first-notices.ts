/**
 * The first texts that people could agree to, as they stood in the program before Phase 14. They
 * prove that the published ones are the same, letter by letter. Never change this file.
 */
import type { PageLanguage, ShownNotice as Notice } from "@arthaveda/core";

const ORDER_EN: Notice = Object.freeze({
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

const ORDER_HI: Notice = Object.freeze({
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
  en: ORDER_EN,
  hi: ORDER_HI,
});

const ACCOUNT_EN: Notice = Object.freeze({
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

const ACCOUNT_HI: Notice = Object.freeze({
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
  en: ACCOUNT_EN,
  hi: ACCOUNT_HI,
});
