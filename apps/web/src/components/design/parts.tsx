"use client";

/**
 * Every shared part in every state, with made-up content. Only /design shows this, and only while
 * developing, so its own words are neither in src/text nor in the built website.
 */
import { useState, type ReactNode } from "react";
import type { CustomerReport } from "@arthaveda/checkout/contract";
import { Frame } from "@/components/site/frame";
import { useSite } from "@/components/site/texts";
import { BirthChart, Mark } from "@/components/ui/chart";
import { Button } from "@/components/ui/button";
import { Facts, PriceLine, ProductCard, Progress, Questions, Steps } from "@/components/ui/content";
import { Dialog } from "@/components/ui/dialog";
import { Check, Choice, Field, Group } from "@/components/ui/field";
import { HouseChart } from "@/components/ui/house-chart";
import { Notice, ShortMessage } from "@/components/ui/notice";
import { QrCode } from "@/components/ui/qr-code";
import { MAIN_COLOURS, type MainColour } from "@/lib/brand";

const PAIRS = {
  title: ["All parts", "सभी हिस्से"],
  about: [
    "Made-up content. This page is missing in the built website.",
    "बनावटी सामग्री। बनी हुई वेबसाइट में यह पेज नहीं है।",
  ],
  colour: ["Main colour", "मुख्य रंग"],
  headings: ["Headings and text", "शीर्षक और पाठ"],
  lead: ["A lead sentence says what the page is for.", "पहला वाक्य बताता है कि पेज किस काम का है।"],
  body: [
    "Body text is easy to read on a small phone, also for older eyes.",
    "सामान्य पाठ छोटे फ़ोन पर भी आराम से पढ़ा जा सकता है।",
  ],
  small: ["Small text for hints.", "संकेतों के लिए छोटा पाठ।"],
  buttons: ["Buttons", "बटन"],
  main: ["Order your report", "अपनी रिपोर्ट ऑर्डर करें"],
  second: ["Read more", "और पढ़ें"],
  danger: ["Delete", "मिटाएँ"],
  link: ["A link", "एक लिंक"],
  off: ["Not possible now", "अभी संभव नहीं"],
  fields: ["Fields", "फ़ील्ड"],
  name: ["Your name", "आपका नाम"],
  hint: ["As written on your papers.", "जैसा आपके कागज़ों में लिखा है।"],
  wrong: ["Enter your name, using letters.", "अपना नाम अक्षरों में लिखें।"],
  who: ["Who is it for?", "यह किसके लिए है?"],
  me: ["Myself", "मेरे लिए"],
  partner: ["Husband or wife", "पति या पत्नी"],
  someone: ["Someone else", "कोई और"],
  agree: ["I agree", "मैं सहमत हूँ"],
  notices: ["Messages", "संदेश"],
  note: ["This is good to know", "यह जानना अच्छा है"],
  care: ["Please look at this", "कृपया इसे देखें"],
  failed: ["This did not work", "यह काम नहीं हुआ"],
  done: ["Saved.", "सहेजा गया।"],
  dialog: ["Open a dialog", "एक डायलॉग खोलें"],
  side: ["Open a side sheet", "किनारे की शीट खोलें"],
  progress: ["Progress", "प्रगति"],
  steps: ["Steps", "चरण"],
  one: ["Give the birth details", "जन्म की जानकारी दें"],
  two: ["We calculate the chart", "हम कुंडली की गणना करते हैं"],
  three: ["Read it", "उसे पढ़ें"],
  chart: ["Birth chart", "जन्म कुंडली"],
  card: ["Product card and price", "रिपोर्ट का कार्ड और कीमत"],
  product: ["A made-up report", "एक बनावटी रिपोर्ट"],
  free: ["The number only tests the sign ₹.", "यह संख्या सिर्फ़ ₹ चिह्न की जाँच के लिए है।"],
  questions: ["Questions", "सवाल"],
  ask: ["Does it open?", "क्या यह खुलता है?"],
  yes: ["Yes, also without JavaScript.", "हाँ, JavaScript के बिना भी।"],
  long: ["Long and tall text", "लंबा और ऊँचा पाठ"],
} as const satisfies Record<string, readonly [string, string]>;

/** A made-up chart. It belongs to nobody. */
const CHART: NonNullable<CustomerReport["chart"]> = {
  firstSign: 9,
  houses: [
    ["jupiter"],
    ["rahu"],
    ["saturn", "mars", "venus", "mercury", "sun"],
    [],
    ["moon"],
    [],
    [],
    ["ketu"],
    [],
    [],
    [],
    [],
  ],
};
/** Squares that look like a code and lead nowhere. */
const QR = {
  size: 21,
  path: Array.from({ length: 21 * 21 }, (_, at) => at)
    .filter((at) => (at * 7 + Math.floor(at / 21) * 5) % 3 === 0)
    .map((at) => `M${at % 21} ${Math.floor(at / 21)}h1v1h-1z`)
    .join(""),
};
const LONG = [
  ["en", "Thiruvananthapuram-Neyyattinkara-Parassala-Kanyakumari-Nagercoil-Tirunelveli"],
  ["hi", "काल्पनिक श्रीमती लक्ष्मीनारायणवेंकटसुब्रह्मण्यम् कृष्णमूर्ति"],
  ["ta", "கற்பனையான திருவனந்தபுரம் நெய்யாற்றின்கரை பாறசாலை"],
  ["te", "కల్పిత శ్రీమతి వెంకటసుబ్రహ్మణ్యం కృష్ణమూర్తి"],
] as const;

function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex min-w-0 flex-col gap-4 border-t border-border pt-6">
      <h2 className="type-section">{title}</h2>
      {children}
    </section>
  );
}

export function DesignParts({
  chartWords,
}: {
  /** The short names of the planets stand with the words of the PDF, on the server. */
  chartWords: Readonly<
    Record<"en" | "hi", { planets: Readonly<Record<string, string>>; chartAlt: string }>
  >;
}) {
  const { t, language } = useSite();
  const say = (key: keyof typeof PAIRS) => PAIRS[key][language === "hi" ? 1 : 0];
  const [colour, setColour] = useState<MainColour>("plum");
  const [who, setWho] = useState("me");
  const [open, setOpen] = useState<"" | "middle" | "side">("");
  return (
    <div data-main={colour === "plum" ? undefined : colour}>
      <Frame strip="orders" wide>
        <h1 className="type-title">{say("title")}</h1>
        <p className="type-lead">{say("about")}</p>
        <Group cards="short" id="colour" legend={say("colour")}>
          {MAIN_COLOURS.map((name) => (
            <Choice
              key={name}
              name="colour"
              label={<span lang="en">{name}</span>}
              checked={colour === name}
              onChange={() => setColour(name)}
            />
          ))}
        </Group>

        <Part title={say("headings")}>
          <p className="flex items-center gap-3 text-primary">
            <Mark size={56} />
            <Mark size={32} />
            <Mark size={16} />
          </p>
          <h3 className="type-title">{say("one")}</h3>
          <h3 className="type-section">{say("two")}</h3>
          <h3 className="type-sub">{say("three")}</h3>
          <p className="type-lead">{say("lead")}</p>
          <p>{say("body")}</p>
          <p className="type-small text-muted-foreground">{say("small")}</p>
        </Part>

        <Part title={say("buttons")}>
          <div className="flex flex-wrap gap-3">
            <Button kind="main">{say("main")}</Button>
            <Button>{say("second")}</Button>
            <Button kind="danger">{say("danger")}</Button>
            <Button kind="link">{say("link")}</Button>
            <Button kind="main" disabled>
              {say("off")}
            </Button>
            <Button kind="main" busy busyText={t.frame.moment}>
              {say("main")}
            </Button>
          </div>
        </Part>

        <Part title={say("fields")}>
          <div className="flex max-w-2xl flex-col gap-6">
            <Field label={say("name")} hint={say("hint")} />
            <Field label={say("name")} error={say("wrong")} defaultValue="123" />
            <Field label={say("name")} multiline />
            <Group cards="short" id="who" legend={say("who")} error={say("wrong")}>
              {(["me", "partner", "someone"] as const).map((key) => (
                <Choice
                  key={key}
                  name="who"
                  label={say(key)}
                  checked={who === key}
                  onChange={() => setWho(key)}
                />
              ))}
              <Choice name="who" label={say("off")} disabled />
            </Group>
            <Check label={say("agree")} hint={say("small")} />
          </div>
        </Part>

        <Part title={say("notices")}>
          <Notice title={say("note")} action={<Button>{say("second")}</Button>}>
            {say("body")}
          </Notice>
          <Notice type="warning" title={say("care")}>
            {say("body")}
          </Notice>
          <Notice type="error" title={say("failed")}>
            {say("body")}
          </Notice>
          <ShortMessage>{say("done")}</ShortMessage>
          <div className="flex flex-wrap gap-3">
            <Button onClick={() => setOpen("middle")}>{say("dialog")}</Button>
            <Button onClick={() => setOpen("side")}>{say("side")}</Button>
          </div>
        </Part>

        <Part title={say("progress")}>
          <Progress
            label={t.status.progress}
            words={t.status}
            steps={[
              { title: t.stages.received[0], state: "done" },
              { title: t.stages.preparing[0], text: t.stages.preparing[1], state: "now" },
              { title: t.stages.almost_done[0], state: "next" },
              { title: t.stages.finished[0], state: "next" },
            ]}
          />
          <Facts
            rows={[
              [t.status.number, "AV-MADE-UP"],
              [t.status.report, say("product")],
            ]}
          />
        </Part>

        <Part title={say("steps")}>
          <Steps
            steps={(["one", "two", "three"] as const).map((key) => ({
              title: say(key),
              text: say("body"),
            }))}
          />
        </Part>

        <Part title={say("chart")}>
          <div className="grid gap-10 lg:grid-cols-2">
            <HouseChart texts={t.houses} />
            <BirthChart
              chart={CHART}
              planets={chartWords[language].planets}
              label={chartWords[language].chartAlt}
            />
          </div>
          <div className="on-main bg-background p-5 text-foreground">
            <HouseChart first={10} texts={t.houses} />
            <div className="mt-4 flex flex-wrap gap-3">
              <Button kind="main">{say("main")}</Button>
              <Button>{say("second")}</Button>
            </div>
          </div>
        </Part>

        <Part title={say("card")}>
          <div className="grid gap-5 bg-surface p-4 sm:grid-cols-2 sm:p-6">
            <ProductCard
              title={say("product")}
              text={say("body")}
              facts={[say("one"), say("two")]}
              price={<PriceLine paise={null} words={t.product} />}
              action={<Button kind="main">{say("main")}</Button>}
            />
            <ProductCard
              title={say("product")}
              text={say("free")}
              facts={[say("three")]}
              price={<PriceLine paise={12_34_567_00} words={t.product} />}
              action={<Button kind="main">{say("main")}</Button>}
            />
          </div>
        </Part>

        <Part title={say("questions")}>
          <Questions
            items={[
              { question: say("ask"), answer: say("yes") },
              { question: say("who"), answer: say("body") },
            ]}
          />
          <div className="w-40">
            <QrCode qr={QR} label={say("small")} />
          </div>
        </Part>

        <Part title={say("long")}>
          {LONG.map(([lang, text]) => (
            <div key={lang} lang={lang} className="flex max-w-xs flex-col gap-2">
              <Button kind="main" className="wrap-anywhere">
                {text}
              </Button>
              <Facts rows={[[text, text]]} />
              <Notice title={text}>{text}</Notice>
            </div>
          ))}
        </Part>
        {open ? (
          <Dialog
            title={say("dialog")}
            side={open === "side"}
            onClose={() => setOpen("")}
            buttons={
              <>
                <Button kind="danger" onClick={() => setOpen("")}>
                  {say("danger")}
                </Button>
                <Button onClick={() => setOpen("")}>{t.account.goBack}</Button>
              </>
            }
          >
            <p>{say("body")}</p>
          </Dialog>
        ) : null}
      </Frame>
    </div>
  );
}
