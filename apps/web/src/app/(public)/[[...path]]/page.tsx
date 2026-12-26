/** One file for every public page. What stands at an address is decided by the active release. */
import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { siteFrame, sitePage } from "@arthaveda/checkout/site";
import { targetAt, type PublicView } from "@arthaveda/core";
import { PublicPage } from "@/components/public/page";
import { wide } from "@/components/public/frame";
import { fill } from "@/lib/fill";
import { TEXTS } from "@/text";

interface Props {
  readonly params: Promise<{ path?: string[] }>;
}
const HIDDEN = { index: false, follow: false } as const;

function wordsOf(view: PublicView) {
  if (view.kind === "page") {
    return { title: view.page.title, description: view.page.description };
  }
  const name =
    view.kind === "sample"
      ? fill(TEXTS[view.language].site.sampleTitle, { name: view.name })
      : view.name;
  return { title: `${name} | ArthaVeda` };
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const result = await sitePage({ headers: await headers() }, (await params).path ?? []);
  if (typeof result === "string") return { title: "ArthaVeda", robots: HIDDEN };
  const { view, origin, mayBeFound } = result;
  const { title, description } = wordsOf(view);
  const at = (address: string) => `${origin}${address === "/" ? "" : address}`;
  return {
    title,
    ...(description ? { description } : {}),
    openGraph: {
      title,
      ...(description ? { description } : {}),
      siteName: "ArthaVeda",
      locale: view.language === "hi" ? "hi_IN" : "en_IN",
    },
    robots: mayBeFound ? { index: true, follow: true } : HIDDEN,
    ...(origin
      ? {
          alternates: {
            canonical: at(view.addresses[view.language]),
            languages: {
              en: at(view.addresses.en),
              hi: at(view.addresses.hi),
              "x-default": at(view.addresses.en),
            },
          },
        }
      : {}),
  };
}

export default async function Page({ params }: Props) {
  const path = (await params).path ?? [];
  const asked = { headers: await headers() };
  const { language, target } = targetAt(path);
  const result = await sitePage(asked, path);
  if (result === "off" && target === "page:home") {
    return (
      <div className={`${wide} flex flex-col gap-3 py-8`}>
        <h1 lang="en" className="type-title">
          ArthaVeda
        </h1>
        <p>{TEXTS[language].site.closed}</p>
      </div>
    );
  }
  if (typeof result === "string") notFound();
  const frame = await siteFrame(asked, language);
  return <PublicPage view={result.view} texts={TEXTS[language]} start={frame?.start ?? "plum"} />;
}
