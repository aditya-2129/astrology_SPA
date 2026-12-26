/** One copy of the published website for the whole process, whichever part asks. It holds no key. */
import { createSiteReader, type SiteReader } from "@arthaveda/database";

const KEY = Symbol.for("arthaveda-site-readers");
export function readerFor(name: string, make: () => SiteReader): SiteReader {
  const holder = globalThis as unknown as Record<symbol, Map<string, SiteReader> | undefined>;
  const readers = (holder[KEY] ??= new Map());
  const known = readers.get(name);
  if (known) return known;
  const reader = make();
  readers.set(name, reader);
  return reader;
}
export const appwriteReader = (
  place: { readonly endpoint: string; readonly projectId: string },
  onProblem: (code: string) => void,
) => readerFor(`${place.endpoint} ${place.projectId}`, () => createSiteReader({ onProblem }));
