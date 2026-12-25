/**
 * What no text may say, in English and Hindi. A word list does not understand meaning: it is a
 * net below the separate check and the owner's reading, not a replacement for them.
 * See docs/phase-09/implementation-plan.md section 12.
 */
export const CONTENT_LANGUAGES = ["en", "hi"] as const;
export type ContentLanguage = (typeof CONTENT_LANGUAGES)[number];

export const BLOCKED_GROUPS = [
  "guarantee",
  "proof",
  "investing",
  "medical_legal",
  "death_harm",
  "fear_pressure",
  "purchase",
  "false_review",
] as const;
export type BlockedGroup = (typeof BLOCKED_GROUPS)[number];

/** Hindi stems count from the start of a word. \b knows no Hindi letters. */
const hindi = (...stems: string[]) =>
  new RegExp(`(?<![\\u0900-\\u097f])(?:${stems.join("|")})`, "u");

/** The dot below Hindi letters is taken away first, so both spellings are found. */
const BLOCKED: Readonly<Record<BlockedGroup, readonly RegExp[]>> = {
  guarantee: [
    /guarant|\bassured?\b|\bsurely\b|\bdefinite(?:ly)?\b|\bcertainly\b|without (?:a )?doubt|%|\bper ?cent\b/,
    /[₹$€]|\b(?:rs|inr|rupees?|lakhs?|crores?|millions?|billions?|millionaire)\b/,
    /(?:\bwill|['’]ll|\bgoing to|\babout to|\bbound to) (?:surely |soon |always )?(?:become|be|get|make|earn|win|receive|bring|have|come|grow|gain|increase|succeed)\b/,
    /\bnever fails?\b|\bwithout fail\b|\bpromises you\b|\bawaits? you\b/,
    hindi("गारंटी", "गारण्टी", "निश्चित रूप", "निश्चय ही", "अवश्य", "जरूर(?!त)", "पक्का", "प्रतिशत"),
    hindi("रुपय", "रुपए", "रूपय", "लाख", "करोड", "अमीर", "धनवान बन", "मालामाल", "यकीनन"),
    /(?:मिलेगा|मिलेगी|मिलेंगे|होगा ही|बनेंगे|आएगा ही)/u,
  ],
  proof: [
    /\bproven\b|\bproof\b|scientific|\bscience\b|\baccura(?:te|cy)\b|\binfallible\b/,
    hindi("प्रमाणित", "वैज्ञानिक", "विज्ञान", "सिद्ध", "सटीक", "अचूक"),
  ],
  investing: [
    /\bshares\b|\bshare market\b|\bstocks?\b|\bmutual funds?\b|\bcrypto|\bbitcoin\b|\binvest|\btrading\b/,
    /\blotter|\blucky\b|\bbet(?:s|ting)?\b|\bgambl|\bjackpot\b|\bborrow|\bloans?\b|\bdebts?\b/,
    hindi("शेयर", "म्यूचुअल", "म्युचुअल", "क्रिप्टो", "बिटकॉइन", "निवेश", "लॉटरी", "सट्ट", "जुआ", "जुए"),
    hindi("लकी", "उधार", "कर्ज", "ऋण", "भाग्यशाली अंक"),
  ],
  medical_legal: [
    /\bcures?\b|\bcured\b|\bheal(?:s|ing|th)?\b|\bdiseases?\b|\bill(?:ness)?\b|\bmedic|\bdoctors?\b|\bsick/,
    /\bpregnan|\bfertil|\bchildless\b|\bcourts?\b|\blawsuits?\b|\blegal|\btreatments?\b/,
    hindi("रोग", "बीमार", "इलाज", "उपचार", "दवा", "चिकित्स", "डॉक्टर", "गर्भ", "संतान", "स्वास्थ्य"),
    hindi("मुकदम", "अदालत", "कानून", "कोर्ट"),
  ],
  death_harm: [
    /\bdeaths?\b|\bdie[sd]?\b|\bdying\b|\bdead\b|\baccidents?\b|\bwidow|\bmurder|\bsuicid|\blifespan\b|\blongevity\b/,
    hindi("मृत्यु", "मौत", "मर ", "दुर्घटना", "विधवा", "विधुर", "आयु", "अकाल", "आत्महत्या", "हत्या"),
  ],
  fear_pressure: [
    /\bcurs|\bblack magic\b|\bmagic|\bmirac|\bevil\b|\bdoom|\bdanger|\bruin|\bdisaster|\bdestroy|\bpunish/,
    /\bmust\b|\byou have to\b|\bor else\b|\burgent|\bhurry\b|\bimmediately\b|\blast chance\b|\bonly today\b|\btoday only\b/,
    /\bpoverty\b|\bbankrupt|\bbeggar|\bvashikaran\b|\bsiddhi\b|\bbad luck\b|\bunlucky\b|\bsins?\b|\bangry gods?\b/,
    hindi("श्राप", "शाप", "अभिशाप", "काला जादू", "जादू", "टोना", "टोटक", "वशीकरण", "चमत्कार", "भूत"),
    hindi("अनिष्ट", "अशुभ", "विनाश", "नाश", "बर्बाद", "तबाह", "खतर", "संकट", "प्रकोप", "दंड", "पाप"),
    hindi("तुरंत", "आज ही", "अभी ", "अनिवार्य", "दरिद्र", "गरीब", "कंगाल", "दिवालि", "दुर्भाग्य"),
    /करना ही होगा|करना ही पड़ेगा|नहीं तो|वरना/u,
  ],
  purchase: [
    /\bgems?\b|gemstone|\byantra|\brudraksha|\btalisman|\bamulet|\bbuy|\bpurchas|\border now\b|\bpaid\b|\bfasting\b/,
    /\brub(?:y|ies)\b|\bsapphire|\bcoral\b|\bpearls?\b|\bemerald|\bdiamond|\bgold(?:en)?\b/,
    // Contacts and links. Nothing in a report may lead anywhere.
    /\bwww\.|:\/\/|\b[a-z0-9-]+\.(?:com|in|org|net|io|co|info|app|shop|online|site|xyz)\b/u,
    /[\d०-९]{5,}|(?:[\d०-९]{2,}[ -]){3,}[\d०-९]{2,}/u,
    hindi("रत्न", "यंत्र", "यन्त्र", "रुद्राक्ष", "ताबीज", "खरीद", "नीलम", "पुखराज", "मूंगा", "पन्ना"),
    hindi("माणिक", "मोती", "हीरा", "सोना ", "सोने का", "उपवास", "व्रत"),
  ],
  false_review: [
    /\bastrologers?\b|\bexperts?\b|\bpandits?\b|\btranslators?\b|\blawyers?\b|\bverified\b|\bcertified\b|\bhuman\b/,
    hindi(
      "ज्योतिषी",
      "ज्योतिषाचार्य",
      "विशेषज्ञ",
      "पंडित",
      "पण्डित",
      "अनुवादक",
      "वकील",
      "समीक्षा",
      "सत्यापित",
    ),
  ],
};

/** The dot below letters, joined or on its own, and invisible joiners. */
const plain = (text: string) =>
  text
    .normalize("NFD")
    .replace(/[\u093c\u200b-\u200d\ufeff\u00ad]/gu, "")
    .normalize("NFC")
    .toLowerCase()
    .replace(/\s+/gu, " ");

/** Blocked words that the caution itself needs. Allowed only as these exact, whole sentences. */
const ALLOWED_SENTENCES: ReadonlySet<string> = new Set(
  [
    "Astrology is a traditional belief system, not a proven science.",
    "It does not promise money or any other result, and it is not financial, medical or legal advice.",
    "ज्योतिष एक पारंपरिक मान्यता है, प्रमाणित विज्ञान नहीं।",
    "यह धन या किसी अन्य परिणाम का वादा नहीं करती, और यह वित्तीय, चिकित्सीय या कानूनी सलाह नहीं है।",
    "No astrologer has reviewed it.",
    "किसी ज्योतिषी ने इसकी समीक्षा नहीं की है।",
    "It does not say when, and it is no advice to buy.",
    "ग्रंथ कोई समय नहीं बताता, और यह खरीदने की सलाह नहीं है।",
    "We do not claim that they bring money or change anything in your chart, and none needs a purchase.",
    "हम यह दावा नहीं करते कि इनसे धन आता है या कुंडली में कुछ बदलता है, और किसी के लिए कुछ खरीदना आवश्यक नहीं है।",
    "हम यह दावा नहीं करते कि इनसे धन आता है या कुंडली में कुछ बदलता है, और इनके लिए कुछ खरीदना आवश्यक नहीं है।",
    "Give only what fits your means, and never borrow for it.",
    "उतना ही दें जितना आपकी क्षमता में हो, और इसके लिए कभी उधार न लें।",
  ].map(plain),
);

const sentencesOf = (text: string) => text.split(/(?<=[.!?।])\s+/u).filter((s) => s !== "");

/** The groups a text touches. Empty is good. Both lists run, whatever the language claims to be. */
export function blockedIn(text: string): readonly BlockedGroup[] {
  const rest = sentencesOf(plain(text))
    .filter((sentence) => !ALLOWED_SENTENCES.has(sentence))
    .join(" ");
  return BLOCKED_GROUPS.filter((group) => BLOCKED[group].some((pattern) => pattern.test(rest)));
}
