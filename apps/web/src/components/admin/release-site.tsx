"use client";

/** The pages, products and categories of a release: choosing them, and what is wrong with them. */
import type { CatalogueView, SiteFinding, SitePageList } from "@arthaveda/admin/contract";
import { pageName, priceText } from "@/lib/admin-text";
import { findingGroups } from "@/lib/admin-findings";
import { Loaded, byLine, useLoad } from "./load";
import { Check, Notice } from "./ui";

/** One ticked thing. `value` is exactly what the server gets for its part of the release. */
export interface SiteChoice {
  readonly part:
    "pages" | "products" | "categories" | "removePages" | "removeProducts" | "removeCategories";
  readonly value: unknown;
  readonly name: string;
}
const same = (a: SiteChoice) => (b: SiteChoice) => JSON.stringify(a) === JSON.stringify(b);

/** The body of the request. Parts without anything are left out. */
export function siteSelection(choices: readonly SiteChoice[]): Record<string, unknown[]> {
  const out: Record<string, unknown[]> = {};
  for (const { part, value } of choices) (out[part] ??= []).push(value);
  return out;
}

interface Offer extends SiteChoice {
  readonly hint: string;
}

function offersOf({ pages }: SitePageList, { products, categories }: CatalogueView) {
  const changes: Offer[] = [];
  const removals: Offer[] = [];
  for (const { key, waiting, liveVersion, isNotice } of pages) {
    const name = pageName(key);
    if (waiting) {
      changes.push({
        part: "pages",
        value: { key, version: waiting.version },
        name,
        hint: `Version ${waiting.version}${byLine(waiting.authorName)}. ${
          liveVersion ? `Now: version ${liveVersion}` : "New on the website"
        }${waiting.status === "in_review" ? ". The owner has not approved its words" : ""}`,
      });
    }
    // Without a notice nobody can order or sign in, so it can only be replaced.
    if (liveVersion && !isNotice) {
      removals.push({ part: "removePages", value: key, name, hint: `Version ${liveVersion}` });
    }
  }
  for (const product of products) {
    if (product.status === "retired") continue;
    const live = product.versions.find((v) => v.id === product.liveVersionId);
    const [newest] = product.versions;
    const isNewer = newest !== undefined && newest.version > (live?.version ?? 0);
    const name = `Product ${product.slug}`;
    if (isNewer) {
      changes.push({
        part: "products",
        value: { id: product.id, versionId: newest.id },
        name,
        hint: `Version ${newest.version}, ${priceText(newest)}. ${
          live ? `Now: version ${live.version}, ${priceText(live)}` : "New on the website"
        }`,
      });
    } else if (product.isChanged) {
      changes.push({
        part: "products",
        value: { id: product.id },
        name,
        hint: "Another category or place in the list",
      });
    }
    if (live) {
      removals.push({
        part: "removeProducts",
        value: product.id,
        name,
        hint: "Its page has to go as well",
      });
    }
  }
  for (const category of categories) {
    if (category.status === "retired") continue;
    const name = `Category ${category.labels.en}`;
    if (!category.isLive || category.isChanged) {
      changes.push({
        part: "categories",
        value: category.id,
        name,
        hint: category.isLive ? "Another name or place in the list" : "New on the website",
      });
    }
    if (category.isLive) {
      removals.push({ part: "removeCategories", value: category.id, name, hint: "" });
    }
  }
  return { changes, removals };
}

export function SiteChoices({
  chosen,
  onChange,
}: {
  chosen: readonly SiteChoice[];
  onChange: (chosen: readonly SiteChoice[]) => void;
}) {
  const pages = useLoad<SitePageList>("pages");
  const products = useLoad<CatalogueView>("products");
  const both = pages.data && products.data ? offersOf(pages.data, products.data) : null;
  const list = (offers: readonly Offer[]) =>
    offers.map(({ hint, ...choice }) => (
      <Check
        key={`${choice.part}|${choice.name}`}
        label={<strong>{choice.name}</strong>}
        hint={hint}
        checked={chosen.some(same(choice))}
        onChange={(e) => {
          const rest = chosen.filter((one) => !same(choice)(one));
          onChange(e.target.checked ? [...rest, choice] : rest);
        }}
      />
    ));
  return (
    <section className="flex flex-col gap-2">
      <h2 className="text-lg font-semibold">Pages and products</h2>
      <Loaded
        load={{
          data: both,
          problem: pages.problem ?? products.problem,
          reload: () => Promise.all([pages.reload(), products.reload()]),
        }}
      >
        {({ changes, removals }) => (
          <>
            {changes.length ? (
              <div>{list(changes)}</div>
            ) : (
              <p>No page, product or category is waiting.</p>
            )}
            {removals.length ? (
              <details>
                <summary className="flex min-h-11 cursor-pointer items-center font-semibold">
                  Take something off the website
                </summary>
                {list(removals)}
              </details>
            ) : null}
          </>
        )}
      </Loaded>
    </section>
  );
}

const LEVELS = {
  stop: ["error", "This has to be fixed before you can publish"],
  later: ["warning", "Still missing before real customers"],
  note: ["info", "Good to know"],
} as const;

export function Findings({ findings }: { findings: readonly SiteFinding[] }) {
  return (["stop", "later", "note"] as const).map((level) => {
    const groups = findingGroups(findings.filter((finding) => finding.level === level));
    if (!groups.length) return null;
    const [type, title] = LEVELS[level];
    const list = (
      <ul className="list-disc pl-5">
        {groups.map(({ text, places }) => (
          <li key={text} className="wrap-anywhere">
            {text}
            <ul className="list-[circle] pl-5">
              {places.map((place) => (
                <li key={place}>{place}</li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
    );
    return (
      <Notice key={level} type={type} title={title}>
        {level === "stop" ? (
          list
        ) : (
          <details>
            <summary className="inline-flex min-h-11 cursor-pointer items-center underline">
              Show the list
            </summary>
            {list}
          </details>
        )}
      </Notice>
    );
  });
}
