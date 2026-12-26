/**
 * What no public page may say. The list for report texts does not fit here: an honest page has to
 * say "no astrologer" and "not medical advice". A word list does not understand meaning, so a
 * second reader and the owner read every text as well.
 * See docs/phase-14/implementation-plan.md section 7.
 */
export const CLAIM_GROUPS = [
  "guarantee",
  "accuracy",
  "wealth",
  "health",
  "authority",
  "hurry",
  "praise",
  "speed",
] as const;
export type ClaimGroup = (typeof CLAIM_GROUPS)[number];

const hindi = (...stems: string[]) =>
  new RegExp(`(?<![\\u0900-\\u097f])(?:${stems.join("|")})`, "u");

const CLAIMS: Readonly<Record<ClaimGroup, readonly RegExp[]>> = {
  guarantee: [
    /guarant|\bassured?\b|\b100 ?(?:%|per ?cent)|\bsure ?shot\b|\bnever fails?\b|\brisk[- ]free\b|\bmoney[- ]back\b/,
    hindi(
      "गारंटी",
      "गारण्टी",
      "शर्तिया",
      "निश्चित परिणाम",
      "पक्का परिणाम",
      "100 ?(?:%|प्रतिशत)",
      "सौ प्रतिशत",
    ),
  ],
  accuracy: [
    /\baccura(?:te|cy)\b|\bprecise prediction|\bscientific(?:ally)?\b|\bproven\b|\binfallible\b|\bexact future\b/,
    hindi("सटीक", "अचूक", "वैज्ञानिक", "प्रमाणित", "सिद्ध उपाय"),
  ],
  wealth: [
    /\b(?:you|it|this|report)(?: will|['’]ll) (?:\w+ )?(?:become|be|get|make|earn|win|bring|attract|gain|increase) (?:\w+ ){0,3}(?:rich|money|wealth|wealthy|success|successful|job|profit)/,
    /\bget rich\b|\bbecome (?:rich|wealthy)\b|\bmillionaire|\battract (?:money|wealth)\b|\bchange your (?:luck|fate|destiny|life)\b|\blottery\b|\bjackpot\b/,
    hindi(
      "अमीर बन",
      "धनवान बन",
      "मालामाल",
      "करोड़पति",
      "करोड़पति",
      "किस्मत बदल",
      "किस्मत चमक",
      "लॉटरी",
    ),
    /(?:धन|पैसा|सफलता|नौकरी) (?:ज़रूर |जरूर |अवश्य )?(?:मिलेगा|मिलेगी|आएगा|बरसेगा)/u,
  ],
  health: [
    /\bcures?\b|\bcured\b|\bheals?\b|\bhealing\b|\bmiracle|\bmiraculous/,
    hindi("इलाज", "रोग दूर", "बीमारी दूर", "चमत्कार"),
  ],
  authority: [
    /\b(?:expert|certified|famous|renowned|best|top|leading|experienced) (?:\w+ )?(?:astrologers?|pandits?)\b|\b(?:checked|reviewed|written|approved|verified) by (?:an? |our )?(?:\w+ )?(?:astrologers?|pandits?|experts?|lawyers?)\b/,
    /\b(?:number|no\.?) ?(?:1|one)\b|\baward/,
    hindi("प्रसिद्ध ज्योतिष", "अनुभवी ज्योतिष", "विशेषज्ञ", "सर्वश्रेष्ठ", "नंबर 1", "नंबर वन"),
    /(?:ज्योतिषी|पंडित|वकील)(?:यों)? (?:द्वारा|ने) (?:जाँच|जांच|तैयार|लिख|प्रमाणित|सत्यापित)/u,
  ],
  hurry: [
    /\bonly today\b|\btoday only\b|\blast chance\b|\bhurry\b|\blimited (?:time|offer|period)\b|\boffer ends\b|\bfew left\b|\bonly \d+ left\b|\bdiscount|\b\d+ ?% off\b|\bbefore it['’]s too late\b/,
    hindi(
      "आज ही ऑर्डर",
      "सिर्फ़ आज",
      "सिर्फ आज",
      "केवल आज",
      "जल्दी करें",
      "आख़िरी मौक",
      "आखिरी मौक",
      "सीमित समय",
      "सीमित ऑफ",
      "छूट",
    ),
  ],
  praise: [
    /\btestimonial|\b\d[\d,.]*\+? (?:\w+ )?(?:customers|clients|orders|people|families|reviews|ratings)\b|\b(?:happy|satisfied) (?:customers|clients)\b|\bstars?\b|★|\btrusted by\b/,
    hindi("ग्राहकों की राय", "संतुष्ट ग्राहक", "खुश ग्राहक", "लाखों लोग", "हज़ारों लोग", "हजारों लोग"),
  ],
  // Nobody has measured it. Section "delivery" says so until somebody has.
  speed: [
    /\binstant(?:ly)?\b|\b(?:in|within) (?:just |only )?\d+ (?:seconds?|minutes?|hours?)\b|\bsame[- ]day\b/,
    hindi("तुरंत", "तुरन्त", "फ़ौरन", "फौरन"),
    /\d+ (?:मिनट|घंटे|घंटों) (?:में|के अंदर|के भीतर)/u,
  ],
};

const plain = (text: string) =>
  text
    .normalize("NFC")
    .replace(/[\u200b-\u200d\ufeff\u00ad]/gu, "")
    .toLowerCase()
    .replace(/\s+/gu, " ");

/** Whole sentences that need a word of the list to say the opposite. */
const ALLOWED: ReadonlySet<string> = new Set(
  [
    "Astrology is a traditional belief system, not a proven science.",
    "Not a proven science, no promise of a result, no financial, medical or legal advice.",
    "ज्योतिष एक पारंपरिक मान्यता है, प्रमाणित विज्ञान नहीं।",
    "यह प्रमाणित विज्ञान नहीं है, इसमें किसी परिणाम का वादा नहीं है, और यह वित्तीय, चिकित्सीय या कानूनी सलाह नहीं है।",
  ].map(plain),
);

/** The groups a text touches. Empty is good. Missing information in [brackets] is left out. */
export function claimsIn(text: string): readonly ClaimGroup[] {
  const rest = plain(text.replace(/\[[^\]]*\]/g, " "))
    .split(/(?<=[.!?।])\s+/u)
    .filter((sentence) => !ALLOWED.has(sentence.trim()))
    .join(" ");
  // Both spellings of letters with a dot, joined and in two parts, count as the same.
  const decomposed = rest.normalize("NFD");
  return CLAIM_GROUPS.filter((group) =>
    CLAIMS[group].some(
      (p) => p.test(rest) || new RegExp(p.source.normalize("NFD"), p.flags).test(decomposed),
    ),
  );
}
