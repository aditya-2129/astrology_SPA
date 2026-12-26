import { StoreError } from "@arthaveda/core";
import type { FileStore, StoredFile } from "../store/files.ts";

export type FileFault =
  /** Nothing was saved. */
  | "refused"
  /** Saved, but the answer was lost. */
  | "answer_lost"
  /** Nothing was saved, and nobody can tell. */
  | "lost"
  /** Only the first part arrived. */
  | "half";

export type MemoryFileSnapshot = Readonly<Record<string, { content: string; createdAt: string }>>;

export class MemoryFileStore implements FileStore {
  readonly files = new Map<string, { content: string; createdAt: string }>();
  /** What goes wrong with the next calls, one after the other. */
  readonly faults: {
    create: (FileFault | null)[];
    read: (true | null)[];
    remove: (true | null)[];
  } = { create: [], read: [], remove: [] };
  readonly calls = { create: 0, read: 0, remove: 0 };
  readonly #now: () => string;

  constructor(options: { readonly now?: () => string } = {}) {
    this.#now = options.now ?? (() => new Date().toISOString());
  }

  snapshot(): MemoryFileSnapshot {
    return Object.fromEntries(this.files);
  }
  loadSnapshot(saved: MemoryFileSnapshot): void {
    this.files.clear();
    for (const [id, file] of Object.entries(saved)) this.files.set(id, file);
  }

  async create(fileId: string, content: string): Promise<void> {
    this.calls.create += 1;
    const fault = this.faults.create.shift() ?? null;
    if (fault === "refused") throw new StoreError("unavailable", "Made-up fault");
    if (this.files.has(fileId)) throw new StoreError("conflict", "The file exists");
    const saved = fault === "half" ? content.slice(0, content.length / 2) : content;
    if (fault !== "lost") this.files.set(fileId, { content: saved, createdAt: this.#now() });
    if (fault) throw new StoreError("unknown_outcome", "Made-up fault");
  }

  async read(fileId: string): Promise<string | null> {
    this.calls.read += 1;
    if (this.faults.read.shift()) throw new StoreError("unavailable", "Made-up fault");
    return this.files.get(fileId)?.content ?? null;
  }

  async remove(fileId: string): Promise<void> {
    this.calls.remove += 1;
    if (this.faults.remove.shift()) throw new StoreError("unavailable", "Made-up fault");
    this.files.delete(fileId);
  }

  async list({
    limit,
    cursorAfter,
  }: {
    readonly limit: number;
    readonly cursorAfter?: string;
  }): Promise<StoredFile[]> {
    const ids = [...this.files.keys()].sort();
    const from = cursorAfter === undefined ? 0 : ids.indexOf(cursorAfter) + 1;
    return ids
      .slice(from, from + limit)
      .map((id) => ({ id, createdAt: this.files.get(id)!.createdAt }));
  }
}
