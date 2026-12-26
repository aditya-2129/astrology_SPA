/** Every kind of section a published page can have. The words are data and shown as plain text. */
import type { ReactNode } from "react";
import {
  PICTURE_SIZE,
  addressOf,
  picturePath,
  type PageLink,
  type PageSection,
  type PublicView,
} from "@arthaveda/core";
import { buttonClass } from "@/components/ui/button-class";
import { Facts, PriceLine, ProductCard, Questions, Steps } from "@/components/ui/content";
import { fill } from "@/lib/fill";
import type { Texts } from "@/text/en";
import { textLink, wide } from "./frame";

export type PageView = Extract<PublicView, { kind: "page" }>;
type Of<T extends PageSection["type"]> = Extract<PageSection, { type: T }>;
interface Around {
  readonly view: PageView;
  readonly texts: Texts;
}

export const Title = ({ children }: { children: string }) => (
  <h2 className="type-section wrap-anywhere">{children}</h2>
);
const Paragraphs = ({ texts }: { texts: readonly string[] }) =>
  texts.map((text, at) => (
    <p key={at} className="wrap-anywhere">
      {text}
    </p>
  ));
/** A plain address in a new visit. Steps that set the language are never opened in advance. */
export const Links = ({
  links,
  view,
}: {
  links: readonly PageLink[];
  view: Pick<PageView, "language">;
}) =>
  links.length === 0 ? null : (
    <ul className="flex flex-wrap gap-x-6">
      {links.map(({ label, to }) => (
        <li key={`${to} ${label}`}>
          <a href={addressOf(to, view.language)} className={textLink}>
            {label}
          </a>
        </li>
      ))}
    </ul>
  );
const Narrow = ({ children }: { children: ReactNode }) => (
  <div className="flex max-w-2xl min-w-0 flex-col gap-3">{children}</div>
);
const Plain = ({ children }: { children: string }) => (
  <span className="font-normal">{children}</span>
);
const TWO = "grid items-start gap-6 lg:grid-cols-2 lg:gap-16";

export function Picture({
  picture,
  text,
  language,
  first,
}: {
  picture: Of<"pictures">["items"][number]["picture"];
  text: string;
  language: PageView["language"];
  /** The one at the top of a page is wanted at once, the others when they come near. */
  first?: boolean;
}) {
  return (
    // The files are made in the right size and format, so nothing has to change them on the way.
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={picturePath(picture, language)}
      alt={text}
      {...PICTURE_SIZE}
      loading={first ? "eager" : "lazy"}
      decoding="async"
      className="h-auto w-full border border-border"
    />
  );
}

function Example({ section }: { section: Of<"example"> }) {
  return (
    <div className={TWO}>
      <Narrow>
        <Title>{section.heading}</Title>
        <p>{section.text}</p>
      </Narrow>
      <figure className="flex min-w-0 flex-col gap-3 border border-border bg-background p-5">
        <figcaption className="type-small text-muted-foreground">{section.label}</figcaption>
        <p className="type-small self-start bg-primary px-2 font-semibold text-primary-foreground">
          {section.tag}
        </p>
        <p>{section.point}</p>
        <Facts rows={section.rows.map(({ title, text }) => [title, text] as const)} />
      </figure>
    </div>
  );
}

export function Cards({
  cards,
  texts: t,
  level,
}: {
  cards: PageView["groups"][number]["cards"];
  texts: Texts;
  level: "h2" | "h3" | "h4";
}) {
  return cards.map(({ slug, name, text, facts, priceMinor, canOrder, href }) => (
    <ProductCard
      key={slug}
      level={level}
      title={name}
      text={text}
      facts={facts}
      price={
        <>
          <PriceLine paise={priceMinor} words={t.product} />
          {canOrder ? null : <p>{t.site.notOpen}</p>}
        </>
      }
      action={
        // Named after its report, because every card has the same button.
        <a href={href} aria-label={`${t.site.see}: ${name}`} className={buttonClass("main")}>
          {t.site.see}
        </a>
      }
    />
  ));
}

function Reports({ section, view, texts }: Around & { section: Of<"reports"> }) {
  const intro = (
    <Narrow>
      <Title>{section.heading}</Title>
      <p>{section.text}</p>
    </Narrow>
  );
  const [first] = view.groups;
  if (view.groups.length === 1 && first!.topic === null && first!.cards.length === 1) {
    return (
      <div className={TWO}>
        {intro}
        <Cards cards={first!.cards} texts={texts} level="h3" />
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-8">
      {intro}
      {view.groups.map(({ topic, cards }) => (
        <div key={topic?.href ?? "rest"} className="flex flex-col gap-4">
          {topic ? (
            <h3 className="type-sub">
              <a href={topic.href} className={textLink}>
                {topic.name}
              </a>
            </h3>
          ) : null}
          <div className="grid gap-6 md:grid-cols-2">
            <Cards cards={cards} texts={texts} level={topic ? "h4" : "h3"} />
          </div>
        </div>
      ))}
    </div>
  );
}

function Contact({ section, view, texts: t }: Around & { section: Of<"contact"> }) {
  const { contact } = view;
  // A missing fact is shown as missing. Nothing is made up, and nothing is hidden.
  const say = (text: string, href?: string) =>
    text === "" ? (
      <span className="text-warning">{t.site.gap}</span>
    ) : href ? (
      <a href={href} className={`${textLink} -my-2.5`}>
        {text}
      </a>
    ) : (
      text
    );
  const mail = (address: string) => say(address, `mailto:${address}`);
  const call = (phone: string) => say(phone, `tel:${phone.replace(/ /g, "")}`);
  return (
    <div className="flex max-w-2xl flex-col gap-10">
      <div className="flex flex-col gap-3">
        <Title>{section.heading}</Title>
        <Facts
          rows={[
            [t.site.contactName, say(contact.legalName)],
            [t.site.address, say(contact.address)],
            [t.site.email, mail(contact.email)],
            [t.site.phone, call(contact.phone)],
            [t.site.hours, say(contact.hours)],
          ]}
        />
      </div>
      <div className="flex flex-col gap-3">
        <Title>{section.complaints}</Title>
        <p>{section.promise}</p>
        <Facts
          rows={[
            [
              t.site.officer,
              contact.officerName && contact.officerTitle
                ? `${contact.officerName}, ${contact.officerTitle}`
                : say(contact.officerName || contact.officerTitle),
            ],
            [t.site.email, mail(contact.officerEmail)],
            [t.site.phone, call(contact.officerPhone)],
          ]}
        />
      </div>
    </div>
  );
}

function Notices({ section, view, texts: t }: Around & { section: Of<"notices"> }) {
  return (
    <Narrow>
      <Title>{section.heading}</Title>
      <p>{section.text}</p>
      <Questions
        items={view.notices.map((notice) => ({
          question: notice.title,
          answer: (
            <div className="flex flex-col gap-3">
              {notice.draft ? <p className="font-semibold text-warning">{notice.draft}</p> : null}
              {notice.sections.map(({ heading, text }) => (
                <div key={heading}>
                  <h3 className="font-semibold">{heading}</h3>
                  <p className="wrap-anywhere">{text}</p>
                </div>
              ))}
              <p>{notice.agreement}</p>
              <p className="type-small wrap-anywhere text-muted-foreground">
                {fill(t.site.version, { name: notice.version })}
              </p>
            </div>
          ),
        }))}
      />
    </Narrow>
  );
}

function Body({ section, view, texts }: Around & { section: PageSection }) {
  const { language } = view;
  switch (section.type) {
    case "steps":
      return (
        <div className="flex flex-col gap-6">
          <Title>{section.heading}</Title>
          <Steps steps={section.items} />
        </div>
      );
    case "entries":
      return (
        <div className="flex flex-col gap-6">
          <Title>{section.heading}</Title>
          <dl className="grid gap-x-16 gap-y-5 sm:grid-cols-2">
            {section.items.map(({ title, text }) => (
              <div key={title} className="min-w-0 wrap-anywhere">
                <dt className="type-sub font-semibold">{title}</dt>
                <dd>{text}</dd>
              </div>
            ))}
          </dl>
        </div>
      );
    case "facts":
      return (
        <div className="flex min-w-0 flex-col gap-3">
          <Title>{section.heading}</Title>
          <Facts
            rows={section.items.map(
              // Longer than a value, so it is not bold.
              ({ title, text }) => [title, <Plain key={title}>{text}</Plain>] as const,
            )}
          />
        </div>
      );
    case "points":
      return (
        <Narrow>
          <Title>{section.heading}</Title>
          <ul className="list-disc pl-5">
            {section.items.map((text) => (
              <li key={text}>{text}</li>
            ))}
          </ul>
        </Narrow>
      );
    case "text":
      return (
        <Narrow>
          <Title>{section.heading}</Title>
          <Paragraphs texts={section.paragraphs} />
          <Links links={section.links} view={view} />
        </Narrow>
      );
    case "disclaimer":
      return (
        <Narrow>
          <Title>{section.heading}</Title>
          <Paragraphs texts={section.paragraphs} />
        </Narrow>
      );
    case "example":
      return <Example section={section} />;
    case "reports":
      return <Reports section={section} view={view} texts={texts} />;
    case "questions":
      return (
        <Narrow>
          <Title>{section.heading}</Title>
          <Questions
            items={section.items.map(({ question, answer }) => ({
              question,
              answer: <p className="wrap-anywhere">{answer}</p>,
            }))}
          />
          <Links links={section.links} view={view} />
        </Narrow>
      );
    case "pictures":
      return (
        <div className="flex flex-col gap-6">
          <Title>{section.heading}</Title>
          <ul className="grid grid-cols-2 gap-4 sm:gap-8">
            {section.items.map(({ picture, text }) => {
              const shown = (
                <>
                  <Picture picture={picture} text="" language={language} />
                  <span className="type-small wrap-anywhere">{text}</span>
                </>
              );
              const look = "flex min-w-0 flex-col gap-2";
              return (
                <li key={picture} className="min-w-0">
                  {view.offer ? (
                    // Too small to read on a phone, so it leads to the readable one.
                    <a href={view.offer.sampleHref} className={`${look} hover:underline`}>
                      {shown}
                    </a>
                  ) : (
                    <div className={look}>{shown}</div>
                  )}
                </li>
              );
            })}
          </ul>
          {view.offer ? (
            <a href={view.offer.sampleHref} className={`${buttonClass()} self-start`}>
              {texts.site.readSample}
            </a>
          ) : null}
        </div>
      );
    case "contact":
      return <Contact section={section} view={view} texts={texts} />;
    case "notices":
      return <Notices section={section} view={view} texts={texts} />;
  }
}

const PAIRED: ReadonlySet<string> = new Set(["needs", "limits", "delivery"]);
const roleOf = (section: PageSection) => ("role" in section ? section.role : undefined);
const isGrey = ({ type }: PageSection) =>
  type === "example" || type === "entries" || type === "pictures";

/** The sections in the order of the page. Short parts about a report share one row. */
export function Sections({ sections, view, texts }: Around & { sections: readonly PageSection[] }) {
  const rows: PageSection[][] = [];
  for (const section of sections) {
    const row = rows.at(-1);
    const isPaired = PAIRED.has(roleOf(section) ?? "");
    if (row && isPaired && PAIRED.has(roleOf(row[0]!) ?? "")) row.push(section);
    else rows.push([section]);
  }
  return rows.map((row, at) => {
    const [first, ...rest] = row;
    const grey = isGrey(first!);
    // Two parts on the same ground are apart by one gap, not by two.
    const joins = at > 0 && grey === isGrey(rows[at - 1]![0]!);
    return (
      <section key={at} className={grey ? "bg-surface" : undefined}>
        <div className={`${wide} pb-10 ${joins ? "" : "pt-10"}`}>
          {rest.length === 0 ? (
            <Body section={first!} view={view} texts={texts} />
          ) : (
            <div className="grid gap-10 lg:grid-cols-2 lg:gap-16">
              <Body section={first!} view={view} texts={texts} />
              <div className="flex min-w-0 flex-col gap-10">
                {rest.map((section, n) => (
                  <Body key={n} section={section} view={view} texts={texts} />
                ))}
              </div>
            </div>
          )}
        </div>
      </section>
    );
  });
}
