/**
 * Words around a finished report that belong to its web page only. They follow the language of the
 * report, not of the website. What the PDF says as well is in `@arthaveda/core`.
 */
import type { ReportView } from "@arthaveda/core";

export interface ReportWords {
  readonly print: string;
  readonly download: string;
  readonly aboutPdf: (pages: number, size: string) => string;
  readonly keepSafe: string;
  /** After a download that did not work. */
  readonly pdfProblems: Readonly<Record<"later" | "busy", { title: string; body: string }>>;
  readonly backToOrder: string;
  readonly backToAccount: string;
}

export const REPORT_TEXT: Record<ReportView["language"], ReportWords> = {
  en: {
    print: "Print",
    download: "Download PDF",
    aboutPdf: (pages, size) => `${pages} pages, ${size}. On a phone, this page is easier to read.`,
    keepSafe:
      "Keep the file safe. It contains birth details, and we can't take back a copy you have downloaded.",
    pdfProblems: {
      later: {
        title: "The PDF can't be loaded now",
        body: "Please try again later. You can read the whole report on this page.",
      },
      busy: {
        title: "This PDF was downloaded many times",
        body: "Please try again in an hour. You can read the whole report on this page.",
      },
    },
    backToOrder: "Back to your order",
    backToAccount: "Back to your account",
  },
  hi: {
    print: "प्रिंट करें",
    download: "PDF डाउनलोड करें",
    aboutPdf: (pages, size) => `${pages} पेज, ${size}। फ़ोन पर पढ़ने के लिए यह पेज ज़्यादा आसान है।`,
    keepSafe: "फ़ाइल संभालकर रखें। इसमें जन्म की जानकारी है, और डाउनलोड हो चुकी कॉपी हम वापस नहीं ले सकते।",
    pdfProblems: {
      later: {
        title: "PDF अभी डाउनलोड नहीं हो पा रही है",
        body: "कृपया थोड़ी देर बाद फिर कोशिश करें। पूरी रिपोर्ट आप इसी पेज पर पढ़ सकते हैं।",
      },
      busy: {
        title: "यह PDF कई बार डाउनलोड हो चुकी है",
        body: "कृपया एक घंटे बाद फिर कोशिश करें। पूरी रिपोर्ट आप इसी पेज पर पढ़ सकते हैं।",
      },
    },
    backToOrder: "अपने ऑर्डर पर वापस जाएँ",
    backToAccount: "अपने अकाउंट पर वापस जाएँ",
  },
};

/** "0.3 MB", never "0.0 MB". */
export const fileSize = (bytes: number) => `${Math.max(bytes / 1_000_000, 0.1).toFixed(1)} MB`;

export type PdfProblem = keyof ReportWords["pdfProblems"];
export const pdfProblem = (value: unknown): PdfProblem | null =>
  value === "later" || value === "busy" ? value : null;
