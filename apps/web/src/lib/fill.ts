/** Puts values into a text with `{braces}`. A missing value stays visible instead of vanishing. */
export const fill = (text: string, values: Readonly<Record<string, string | number>>): string =>
  text.replace(/\{(\w+)\}/g, (all, name: string) => String(values[name] ?? all));

/** The text cut at its values, for one that needs an element such as a link inside. */
export const cut = (text: string): readonly { readonly text: string; readonly name?: string }[] =>
  text
    .split(/(\{\w+\})/)
    .filter(Boolean)
    .map((part) =>
      /^\{\w+\}$/.test(part) ? { text: part, name: part.slice(1, -1) } : { text: part },
    );
