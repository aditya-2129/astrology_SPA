"use client";

/** Products, their versions with price, and the categories they stand in. */
import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { CatalogueView, DefinitionChoice } from "@arthaveda/admin/contract";
import { priceText } from "@/lib/admin-text";
import { ActionDialog, ProblemNotice, useAction } from "./action";
import { PageTitle, useConsole } from "./console";
import { Blocked } from "./frame";
import { Loaded, useLoad } from "./load";
import {
  Button,
  Check,
  Field,
  FieldError,
  StatusLabel,
  buttonClass,
  inputClass,
  type StatusName,
} from "./ui";

type Product = CatalogueView["products"][number];
type Category = CatalogueView["categories"][number];
type Reload = () => Promise<unknown>;

const PRODUCT_STATUS: Record<string, StatusName> = {
  draft: "not_yet",
  active: "for_sale",
  paused: "paused",
  retired: "ended",
};
const SLUG = /^(?=.{2,28}$)[a-z0-9]+(-[a-z0-9]+)*$/;
const slugMistake = (slug: string) =>
  SLUG.test(slug)
    ? undefined
    : "Use 2 to 28 small letters and digits, with single - between the words.";
const orderMistake = (order: string) =>
  /^\d{1,4}$/.test(order) ? undefined : "Enter a whole number from 0 to 9999.";
/** An address that exists already answers like a change by someone else. */
const TAKEN = "This address is taken, or someone else was faster. Nothing has been saved.";

/** Leaving asks first while something typed would be lost. */
function useTyped(id: string, what: string, isTyped: boolean) {
  const { setUnsaved } = useConsole();
  useEffect(() => {
    setUnsaved(id, isTyped ? what : null);
    return () => setUnsaved(id, null);
  }, [id, isTyped, setUnsaved, what]);
}

const linkClass =
  "inline-flex min-h-11 items-center font-semibold text-primary underline underline-offset-4";

export function Products() {
  const load = useLoad<CatalogueView>("products");
  return (
    <>
      <PageTitle>Products</PageTitle>
      <p className="max-w-prose">
        A new product, price or category reaches the website only after it is published on Releases.
        Pausing a product works at once.
      </p>
      <Loaded load={load}>
        {(data) => (
          <>
            <ul className="divide-y divide-border">
              {data.products.map((product) => {
                const live = product.versions.find((v) => v.id === product.liveVersionId);
                return (
                  <li
                    key={product.id}
                    className="grid gap-1 py-4 lg:grid-cols-[260px_1fr_auto] lg:items-center lg:gap-4"
                  >
                    <div>
                      <Link href={`/admin/products/${product.id}`} className={linkClass}>
                        {product.slug}
                      </Link>
                    </div>
                    <p className="text-sm">
                      {live && product.status === "paused"
                        ? "Paused, so visitors don't see it"
                        : live
                          ? `On the website: version ${live.version}, ${priceText(live)}`
                          : "Not on the website"}
                    </p>
                    <div>
                      <StatusLabel status={PRODUCT_STATUS[product.status] ?? "disabled"} />
                    </div>
                  </li>
                );
              })}
            </ul>
            <NewProduct categories={data.categories} reload={load.reload} />
            <Categories categories={data.categories} reload={load.reload} />
          </>
        )}
      </Loaded>
    </>
  );
}

function CategoryChoice({
  categories,
  value,
  onChange,
}: {
  categories: readonly Category[];
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <label className="flex flex-col gap-1">
      <span className="font-semibold">Category</span>
      <select className={inputClass()} value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">None</option>
        {categories
          .filter((c) => c.status !== "retired" || c.id === value)
          .map((c) => (
            <option key={c.id} value={c.id}>
              {c.labels.en}
            </option>
          ))}
      </select>
    </label>
  );
}

function NewProduct({ categories, reload }: { categories: readonly Category[]; reload: Reload }) {
  const { toast } = useConsole();
  const router = useRouter();
  const action = useAction();
  const [form, setForm] = useState({ slug: "", categoryId: "", order: "10" });
  useTyped("new-product", "the new product", form.slug !== "");
  const [errors, setErrors] = useState<{ slug?: string | undefined; order?: string | undefined }>(
    {},
  );
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (action.locked) return action.retry();
    const wrong = { slug: slugMistake(form.slug), order: orderMistake(form.order) };
    setErrors(wrong);
    if (wrong.slug || wrong.order) return;
    void action.run<{ id: string }>({
      request: {
        method: "POST",
        path: "products",
        body: {
          slug: form.slug,
          kind: "birth_report",
          categoryId: form.categoryId || null,
          sortOrder: Number(form.order),
        },
        keyed: true,
      },
      onSuccess: ({ id }) => {
        toast("Product created");
        void reload();
        router.push(`/admin/products/${id}`);
      },
    });
  };
  return (
    <details className="rounded-lg border border-border px-3">
      <summary className="flex min-h-12 cursor-pointer items-center font-semibold">
        New product
      </summary>
      <form
        method="post"
        noValidate
        onSubmit={submit}
        className="flex max-w-150 flex-col gap-4 pb-4"
      >
        <Field
          label="Address"
          hint="The last part of its page, such as dhan-yog. It can't be changed later."
          autoCapitalize="none"
          value={form.slug}
          error={errors.slug}
          onChange={(e) => setForm({ ...form, slug: e.target.value.trim() })}
        />
        <CategoryChoice
          categories={categories}
          value={form.categoryId}
          onChange={(categoryId) => setForm({ ...form, categoryId })}
        />
        <Field
          label="Place in the list"
          hint="Small numbers come first."
          inputMode="numeric"
          value={form.order}
          error={errors.order}
          onChange={(e) => setForm({ ...form, order: e.target.value })}
        />
        <ProblemNotice
          action={action}
          body={action.problem?.code === "stale" ? TAKEN : undefined}
        />
        <Button type="submit" kind="main" className="self-start" busy={action.running}>
          Create product
        </Button>
      </form>
    </details>
  );
}

function Categories({ categories, reload }: { categories: readonly Category[]; reload: Reload }) {
  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-lg font-semibold">Categories</h2>
      <p className="max-w-prose text-sm">
        Visitors see categories once products stand in at least two of them.
      </p>
      {categories.map((category) => (
        <details key={category.id} className="rounded-lg border border-border px-3">
          <summary className="flex min-h-12 cursor-pointer items-center gap-2">
            <strong>{category.labels.en}</strong>
            {category.isLive ? <StatusLabel status="content_live" /> : null}
          </summary>
          <CategoryForm key={category.rev} category={category} reload={reload} />
        </details>
      ))}
      <details className="rounded-lg border border-border px-3">
        <summary className="flex min-h-12 cursor-pointer items-center font-semibold">
          New category
        </summary>
        <CategoryForm key={categories.length} category={null} reload={reload} />
      </details>
    </section>
  );
}

function CategoryForm({ category, reload }: { category: Category | null; reload: Reload }) {
  const { toast } = useConsole();
  const action = useAction();
  const start = {
    slug: category?.slug ?? "",
    en: category?.labels.en ?? "",
    hi: category?.labels.hi ?? "",
    order: String(category?.sortOrder ?? 10),
  };
  const [form, setForm] = useState(start);
  useTyped(
    `category-${category?.id ?? "new"}`,
    category ? `the category ${category.labels.en}` : "the new category",
    JSON.stringify(form) !== JSON.stringify(start),
  );
  const [errors, setErrors] = useState<Partial<Record<keyof typeof form, string | undefined>>>({});
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (action.locked) return action.retry();
    const name = (text: string) => (text.trim() ? undefined : "Enter a name.");
    const wrong = {
      slug: category ? undefined : slugMistake(form.slug),
      en: name(form.en),
      hi: name(form.hi),
      order: orderMistake(form.order),
    };
    setErrors(wrong);
    if (Object.values(wrong).some(Boolean)) return;
    const body = {
      labels: { en: form.en.trim(), hi: form.hi.trim() },
      sortOrder: Number(form.order),
    };
    void action.run({
      request: category
        ? {
            method: "PATCH",
            path: `categories/${category.id}`,
            body: { ...body, expectedRev: category.rev },
            keyed: true,
          }
        : { method: "POST", path: "categories", body: { ...body, slug: form.slug }, keyed: true },
      onSuccess: () => {
        toast(category ? "Category saved" : "Category created");
        void reload();
      },
    });
  };
  const set = (patch: Partial<typeof form>) => setForm({ ...form, ...patch });
  return (
    <form method="post" noValidate onSubmit={submit} className="flex max-w-150 flex-col gap-4 pb-4">
      {category ? (
        <p className="text-sm">Address: {category.slug}</p>
      ) : (
        <Field
          label="Address"
          hint="Such as money. It can't be changed later."
          autoCapitalize="none"
          value={form.slug}
          error={errors.slug}
          onChange={(e) => set({ slug: e.target.value.trim() })}
        />
      )}
      <Field
        label="Name in English"
        value={form.en}
        error={errors.en}
        onChange={(e) => set({ en: e.target.value })}
      />
      <Field
        label="Name in Hindi"
        lang="hi"
        value={form.hi}
        error={errors.hi}
        onChange={(e) => set({ hi: e.target.value })}
      />
      <Field
        label="Place in the list"
        inputMode="numeric"
        value={form.order}
        error={errors.order}
        onChange={(e) => set({ order: e.target.value })}
      />
      <ProblemNotice
        action={action}
        body={action.problem?.code === "stale" && !category ? TAKEN : undefined}
      />
      <Button type="submit" kind="main" className="self-start" busy={action.running}>
        {category ? "Save category" : "Create category"}
      </Button>
    </form>
  );
}

export function ProductScreen({ id }: { id: string }) {
  const load = useLoad<CatalogueView>("products");
  return (
    <>
      <Link href="/admin/products" className={`${buttonClass("link")} self-start`}>
        Back to products
      </Link>
      <Loaded load={load}>
        {(data) => {
          const product = data.products.find((p) => p.id === id);
          return product ? (
            <OneProduct product={product} data={data} reload={load.reload} />
          ) : (
            <Blocked kind="not-found" />
          );
        }}
      </Loaded>
    </>
  );
}

const STEPS = {
  paused: {
    button: "Pause",
    title: "Pause this product?",
    text: "New orders stop at once, and its page disappears from the website within a few minutes. Orders that exist already are not changed.",
    done: "Product paused",
  },
  active: {
    button: "Sell again",
    title: "Sell this product again?",
    text: "Its page comes back within a few minutes, and customers can order it if orders are open.",
    done: "Product for sale again",
  },
  retired: {
    button: "End for good",
    title: "End this product for good?",
    text: "It can never be sold again, and its address can't be used for another product. Orders that exist already are not changed.",
    done: "Product ended",
  },
} as const;

function OneProduct({
  product,
  data,
  reload,
}: {
  product: Product;
  data: CatalogueView;
  reload: Reload;
}) {
  const { toast } = useConsole();
  const [step, setStep] = useState<keyof typeof STEPS | null>(null);
  const isEnded = product.status === "retired";
  const steps = (
    { active: ["paused", "retired"], paused: ["active", "retired"], draft: ["retired"] } as Record<
      string,
      (keyof typeof STEPS)[]
    >
  )[product.status];
  return (
    <>
      <PageTitle>{product.slug}</PageTitle>
      <p className="flex flex-wrap items-center gap-3">
        <StatusLabel status={PRODUCT_STATUS[product.status] ?? "disabled"} />
        <Link href={`/admin/pages/report-${product.slug}`} className={linkClass}>
          Its page
        </Link>
      </p>
      {steps ? (
        <div className="flex flex-wrap gap-2">
          {steps.map((name) => (
            <Button key={name} onClick={() => setStep(name)}>
              {STEPS[name].button}
            </Button>
          ))}
        </div>
      ) : null}
      <section className="flex flex-col gap-2">
        <h2 className="text-lg font-semibold">Versions</h2>
        {product.versions.length ? (
          <ul className="divide-y divide-border">
            {product.versions.map((v) => (
              <li key={v.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-3">
                <strong>Version {v.version}</strong>
                <span>{priceText(v)}</span>
                <span>
                  {v.languageCodes.map((code) => (code === "hi" ? "Hindi" : "English")).join(", ")}
                </span>
                <span className="text-sm text-muted-foreground">Report {v.report}</span>
                {v.id === product.liveVersionId ? <StatusLabel status="content_live" /> : null}
              </li>
            ))}
          </ul>
        ) : (
          <p>No versions yet. A product needs one before it can be published.</p>
        )}
      </section>
      {isEnded ? null : (
        <>
          <NewVersion
            key={`version-${product.versions.length}`}
            product={product}
            definitions={data.definitions}
            maxPriceMinor={data.maxPriceMinor}
            reload={reload}
          />
          <Placing
            key={`place-${product.rev}`}
            product={product}
            categories={data.categories}
            reload={reload}
          />
        </>
      )}
      {step ? (
        <ActionDialog
          title={STEPS[step].title}
          confirm={STEPS[step].button}
          danger={step === "retired"}
          needsCode={step !== "paused"}
          request={{
            method: "POST",
            path: `products/${product.id}/status`,
            body: { expectedRev: product.rev, status: step },
            keyed: true,
          }}
          onClose={() => setStep(null)}
          onSuccess={() => {
            toast(STEPS[step].done);
            setStep(null);
            void reload();
          }}
        >
          <p>{STEPS[step].text}</p>
        </ActionDialog>
      ) : null}
    </>
  );
}

const KINDS = [
  ["form", "formDefinitionId", "Order form"],
  ["plan", "calculationPlanId", "Calculation"],
  ["report", "reportDefinitionId", "Report"],
  ["pdf", "pdfTemplateId", "PDF"],
] as const;

function NewVersion({
  product,
  definitions,
  maxPriceMinor,
  reload,
}: {
  product: Product;
  definitions: readonly DefinitionChoice[];
  maxPriceMinor: number;
  reload: Reload;
}) {
  const { toast } = useConsole();
  const action = useAction();
  const last = product.versions[0];
  const oldPrice = last ? String(last.priceMinor / 100) : "0";
  const [price, setPrice] = useState(oldPrice);
  useTyped("new-version", "the new version", price !== oldPrice);
  const [languages, setLanguages] = useState<readonly string[]>(
    last?.languageCodes ?? ["en", "hi"],
  );
  const [chosen, setChosen] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      KINDS.map(([kind, field]) => [
        field,
        // What the last version used, or the newest one of each kind.
        last?.definitions[field] ??
          definitions.filter((d) => d.kind === kind).toSorted((a, b) => b.version - a.version)[0]
            ?.id ??
          "",
      ]),
    ),
  );
  const [errors, setErrors] = useState<{
    price?: string | undefined;
    languages?: string | undefined;
  }>({});
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (action.locked) return action.retry();
    const plain = price.replace(/[,\s]/g, "");
    const wrong = {
      price: !/^\d{1,7}(\.\d{1,2})?$/.test(plain)
        ? "Enter an amount such as 499."
        : Number(plain) * 100 > maxPriceMinor
          ? `The highest price is ${priceText({ priceMinor: maxPriceMinor, currency: "INR" })}. You can change it in Settings.`
          : undefined,
      languages: languages.length ? undefined : "Choose at least one.",
    };
    setErrors(wrong);
    if (wrong.price || wrong.languages) return;
    void action.run({
      request: {
        method: "POST",
        path: `products/${product.id}/versions`,
        body: {
          priceMinor: Math.round(Number(plain) * 100),
          currency: "INR",
          languageCodes: languages,
          definitions: chosen,
        },
        keyed: true,
      },
      onSuccess: () => {
        toast("Version created");
        void reload();
      },
    });
  };
  return (
    <details className="rounded-lg border border-border px-3">
      <summary className="flex min-h-12 cursor-pointer items-center font-semibold">
        New version, for another price or report
      </summary>
      <form
        method="post"
        noValidate
        onSubmit={submit}
        className="flex max-w-150 flex-col gap-4 pb-4"
      >
        <Field
          label="Price in rupees"
          hint="0 means: no price has been decided. Only the owner can publish a price."
          inputMode="decimal"
          value={price}
          error={errors.price}
          onChange={(e) => setPrice(e.target.value)}
        />
        <fieldset>
          <legend className="font-semibold">Languages of the report</legend>
          {(
            [
              ["en", "English"],
              ["hi", "Hindi"],
            ] as const
          ).map(([code, name]) => (
            <Check
              key={code}
              label={name}
              checked={languages.includes(code)}
              onChange={(e) =>
                setLanguages(
                  ["en", "hi"].filter((c) =>
                    c === code ? e.target.checked : languages.includes(c),
                  ),
                )
              }
            />
          ))}
          {errors.languages ? (
            <FieldError id="languages-error">{errors.languages}</FieldError>
          ) : null}
        </fieldset>
        {KINDS.map(([kind, field, name]) => (
          <label key={field} className="flex flex-col gap-1">
            <span className="font-semibold">{name}</span>
            <select
              className={inputClass()}
              value={chosen[field]}
              onChange={(e) => setChosen({ ...chosen, [field]: e.target.value })}
            >
              {definitions
                .filter((d) => d.kind === kind)
                .map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.key}, version {d.version}
                    {d.status === "published" ? "" : " (in review)"}
                  </option>
                ))}
            </select>
          </label>
        ))}
        <ProblemNotice action={action} />
        <Button type="submit" kind="main" className="self-start" busy={action.running}>
          Create version
        </Button>
      </form>
    </details>
  );
}

function Placing({
  product,
  categories,
  reload,
}: {
  product: Product;
  categories: readonly Category[];
  reload: Reload;
}) {
  const { toast } = useConsole();
  const action = useAction();
  const [categoryId, setCategoryId] = useState(product.categoryId ?? "");
  const [order, setOrder] = useState(String(product.sortOrder));
  const [error, setError] = useState<string>();
  useTyped(
    "placing",
    "the category and place",
    categoryId !== (product.categoryId ?? "") || order !== String(product.sortOrder),
  );
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (action.locked) return action.retry();
    const wrong = orderMistake(order);
    setError(wrong);
    if (wrong) return;
    void action.run({
      request: {
        method: "PATCH",
        path: `products/${product.id}`,
        body: {
          expectedRev: product.rev,
          categoryId: categoryId || null,
          sortOrder: Number(order),
        },
        keyed: true,
      },
      onSuccess: () => {
        toast("Product saved");
        void reload();
      },
    });
  };
  return (
    <details className="rounded-lg border border-border px-3">
      <summary className="flex min-h-12 cursor-pointer items-center font-semibold">
        Category and place in the list
      </summary>
      <form
        method="post"
        noValidate
        onSubmit={submit}
        className="flex max-w-150 flex-col gap-4 pb-4"
      >
        <CategoryChoice categories={categories} value={categoryId} onChange={setCategoryId} />
        <Field
          label="Place in the list"
          hint="Small numbers come first."
          inputMode="numeric"
          value={order}
          error={error}
          onChange={(e) => setOrder(e.target.value)}
        />
        <ProblemNotice action={action} />
        <Button type="submit" kind="main" className="self-start" busy={action.running}>
          Save
        </Button>
      </form>
    </details>
  );
}
