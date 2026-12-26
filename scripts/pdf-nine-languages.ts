/**
 * The pages in all nine planned languages, on this computer only: the real template, with general
 * sentences, a very long name, mixed scripts and a table over several pages. It says for each
 * language whether the PDF can be read back exactly. Only English and Hindi are offered.
 *
 *   node scripts/pdf-nine-languages.ts <folder with the Noto fonts> <folder for the PDFs>
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { findDifference, pdfData, readPdf, type PdfData } from "@arthaveda/pdf";
import { births } from "./made-up-report.ts";
import { savedReports, subjectOf, template } from "./made-up-pdf.ts";

const ASSETS = resolve(import.meta.dirname, "../packages/pdf/assets");
/** Font, a long made-up name, and two general sentences with joined letters. */
const LANGUAGES: Record<string, readonly [string, string, string]> = {
  en: [
    "",
    "Wolfeschlegelsteinhausen",
    "Work and knowledge grow with patience. Nothing here is a promise.",
  ],
  hi: ["", "श्रीकृष्णचन्द्रविद्यालङ्कार", "धैर्य से कार्य और ज्ञान बढ़ते हैं। श्रद्धा, क्षमा और प्रयत्न अच्छे मित्र हैं।"],
  mr: ["", "ज्ञानेश्वरकृष्णराव", "धैर्याने कार्य आणि ज्ञान वाढते. श्रद्धा, क्षमा आणि प्रयत्न हे चांगले मित्र आहेत."],
  bn: [
    "Bengali",
    "শ্রীকৃষ্ণচন্দ্রবিদ্যালঙ্কার",
    "ধৈর্যের সঙ্গে কর্ম ও জ্ঞান বৃদ্ধি পায়। শ্রদ্ধা, ক্ষমা ও প্রচেষ্টা ভালো বন্ধু।",
  ],
  gu: [
    "Gujarati",
    "શ્રીકૃષ્ણચંદ્રવિદ્યાલંકાર",
    "ધૈર્યથી કાર્ય અને જ્ઞાન વધે છે. શ્રદ્ધા, ક્ષમા અને પ્રયત્ન સારા મિત્રો છે.",
  ],
  pa: ["Gurmukhi", "ਗੁਰਪ੍ਰੀਤਸਿੰਘਗਿਆਨੀ", "ਧੀਰਜ ਨਾਲ ਕੰਮ ਅਤੇ ਗਿਆਨ ਵਧਦੇ ਹਨ। ਸ਼ਰਧਾ, ਖਿਮਾ ਅਤੇ ਪ੍ਰੇਮ ਚੰਗੇ ਮਿੱਤਰ ਹਨ।"],
  ta: [
    "Tamil",
    "ஸ்ரீகிருஷ்ணசந்திரன்",
    "பொறுமையுடன் வேலையும் அறிவும் வளரும். நம்பிக்கை, மன்னிப்பு, முயற்சி நல்ல நண்பர்கள்.",
  ],
  te: [
    "Telugu",
    "శ్రీకృష్ణచంద్రవిద్యాలంకార",
    "ఓర్పుతో పని మరియు జ్ఞానం పెరుగుతాయి. శ్రద్ధ, క్షమ మరియు ప్రయత్నం మంచి మిత్రులు.",
  ],
  kn: [
    "Kannada",
    "ಶ್ರೀಕೃಷ್ಣಚಂದ್ರವಿದ್ಯಾಲಂಕಾರ",
    "ತಾಳ್ಮೆಯಿಂದ ಕೆಲಸ ಮತ್ತು ಜ್ಞಾನ ಬೆಳೆಯುತ್ತವೆ. ಶ್ರದ್ಧೆ, ಕ್ಷಮೆ ಮತ್ತು ಪ್ರಯತ್ನ ಒಳ್ಳೆಯ ಸ್ನೇಹಿತರು.",
  ],
};

const [fonts, out] = process.argv.slice(2);
if (!fonts || !out) throw new Error("Use: node scripts/pdf-nine-languages.ts <fonts> <folder>");
mkdirSync(out, { recursive: true });
const { NodeCompiler } = await import("@myriaddreamin/typst-ts-node-compiler");
const source = readFileSync(join(ASSETS, "typst-report-1.typ"), "utf8");
const own = ["NotoSans", "NotoSansDevanagari"].flatMap((name) =>
  ["Regular", "SemiBold"].map((weight) => join(ASSETS, "fonts", `${name}-${weight}.ttf`)),
);
own.push(join(ASSETS, "fonts", "NotoSerif-SemiBold.ttf"));
const birth = births[0]!;
const [english] = await savedReports(birth);

for (const [language, [font, name, words]] of Object.entries(LANGUAGES)) {
  const plain = pdfData(english!, { ...subjectOf(birth, "en"), name: `${name} ${name}` }, template);
  // The words of the report stay in English beside the others, so every page mixes scripts.
  const data = {
    ...plain,
    view: {
      ...plain.view,
      language,
      chapters: plain.view.chapters.map((chapter, at) => ({
        ...chapter,
        notes: [words, ...chapter.notes],
        tables: chapter.tables.map((table) => ({
          ...table,
          rows:
            at > 5
              ? table.rows
              : Array.from({ length: 60 }, (_, n) =>
                  table.head.map((_cell, c) =>
                    c === 0 ? `${n + 1}` : words.split(/[ .।,]+/u)[(n + c) % 8]!,
                  ),
                ),
        })),
      })),
    },
  } as unknown as PdfData;
  const sans = ["Noto Sans", "Noto Sans Devanagari", ...(font ? [`Noto Sans ${font}`] : [])];
  const list = `(${sans.map((one) => `"${one}"`).join(", ")})`;
  const main = source
    .replace(/^#let serif = .*$/mu, `#let serif = ${list}`)
    .replace(/^#let sans = .*$/mu, `#let sans = ${list}`)
    .replace(/^#let hi = .*$/mu, `#let hi = ${language !== "en"}`);
  const more = font
    ? ["Regular", "SemiBold"].map((w) => join(fonts, `NotoSans${font}-${w}.ttf`))
    : [];
  const compiler = NodeCompiler.create({
    workspace: resolve(out),
    fontArgs: [{ fontBlobs: [...own, ...more].map((path) => readFileSync(path)) }],
  });
  const made = compiler.compile({ mainFileContent: main, inputs: { data: JSON.stringify(data) } });
  if (!made.result || made.hasError() || made.takeWarnings()) {
    console.log(`${language}: not made`);
    process.exitCode = 1;
    continue;
  }
  const pdf = compiler.pdf(made.result, { pdfStandard: "ua-1" as never });
  writeFileSync(join(out, `${language}.pdf`), pdf);
  const pages = await readPdf(pdf);
  const difference = findDifference(data, pages);
  const read = difference
    ? `differs (${difference.kind} at ${difference.at})`
    : "read back exactly";
  console.log(`${language}: ${pages.length} pages, ${read}`);
}
