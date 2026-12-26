/**
 * Private files. Nothing in here knows what a file holds, and nothing gives a link to one: every
 * file goes through our own server, which decides each time who may have it.
 */
export interface StoredFile {
  readonly id: string;
  readonly createdAt: string;
}
export interface FileStore {
  /** Refused with `conflict` when the ID is taken, also by a half-finished upload. */
  create(fileId: string, content: string): Promise<void>;
  /** Null: there is no such file, or it was never finished. */
  read(fileId: string): Promise<string | null>;
  /** Certain: it returns only when the file is gone, or was never there. */
  remove(fileId: string): Promise<void>;
  list(query: { readonly limit: number; readonly cursorAfter?: string }): Promise<StoredFile[]>;
}
