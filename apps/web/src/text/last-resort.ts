/**
 * In both languages, because a broken page cannot say which one was chosen. Written again here, so
 * that no page has to load all words twice. A test compares them with en.ts and hi.ts.
 */
export const LAST_RESORT = [
  {
    language: "en",
    title: "This page could not be shown",
    text: "The mistake is on our side. Try again in a few minutes.",
    again: "Try again",
  },
  {
    language: "hi",
    title: "यह पेज नहीं दिखाया जा सका",
    text: "गलती हमारी तरफ़ से है। कुछ मिनट बाद फिर कोशिश करें।",
    again: "फिर कोशिश करें",
  },
] as const;
