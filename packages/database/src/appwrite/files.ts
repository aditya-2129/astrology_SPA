import { Client, Query, Storage } from "node-appwrite";
import { InputFile } from "node-appwrite/file";
import { StoreError } from "@arthaveda/core";
import type { FileStore } from "../store/files.ts";
import { mapAppwriteError } from "./errors.ts";

export const PRIVATE_FILES_BUCKET_ID = "private-files";
/** The store takes only a few kinds of files, and it cannot look into this one. */
const FILE_NAME = "report.json";

export interface StorageLike {
  createFile(params: {
    bucketId: string;
    fileId: string;
    file: InputFile;
    permissions?: string[];
  }): Promise<unknown>;
  getFileDownload(params: { bucketId: string; fileId: string }): Promise<unknown>;
  getFile(params: { bucketId: string; fileId: string }): Promise<unknown>;
  deleteFile(params: { bucketId: string; fileId: string }): Promise<unknown>;
  listFiles(params: {
    bucketId: string;
    queries?: string[];
    total?: boolean;
  }): Promise<{ files: { $id: string; $createdAt: string }[] }>;
}

/**
 * The SDK promises bytes, but unpacks an answer that Appwrite calls JSON, and our file is JSON.
 * Written back it is the same text, and the seal inside shows whether anything was changed.
 */
function textOf(answer: unknown): string {
  if (typeof answer === "string") return answer;
  if (answer instanceof ArrayBuffer) return Buffer.from(answer).toString("utf8");
  if (ArrayBuffer.isView(answer)) {
    return Buffer.from(answer.buffer, answer.byteOffset, answer.byteLength).toString("utf8");
  }
  return JSON.stringify(answer) ?? "";
}

const isGone = (error: unknown) => mapAppwriteError(error, "read").code === "not_found";
/** A missing bucket is a mistake in the setup and never "no such file". */
const isBucketMissing = (error: unknown) =>
  (error as { type?: unknown } | null)?.type === "storage_bucket_not_found";

export function createAppwriteFileStore(
  storage: StorageLike,
  bucketId: string = PRIVATE_FILES_BUCKET_ID,
): FileStore {
  const bucketMissing = () => new StoreError("invalid", "The store for files is missing");
  return {
    async create(fileId, content) {
      try {
        const file = InputFile.fromBuffer(Buffer.from(content, "utf8"), FILE_NAME);
        await storage.createFile({ bucketId, fileId, file, permissions: [] });
      } catch (error) {
        if (isBucketMissing(error)) throw bucketMissing();
        throw mapAppwriteError(error, "during_commit");
      }
    },
    async read(fileId) {
      try {
        return textOf(await storage.getFileDownload({ bucketId, fileId }));
      } catch (error) {
        // Called JSON and is not: a broken file, which the caller replaces.
        if (error instanceof SyntaxError) return "";
        if (isBucketMissing(error)) throw bucketMissing();
        if (isGone(error)) return null;
        throw mapAppwriteError(error, "read");
      }
    },
    async remove(fileId) {
      try {
        await storage.deleteFile({ bucketId, fileId });
      } catch (error) {
        if (isBucketMissing(error)) throw bucketMissing();
        if (!isGone(error)) throw mapAppwriteError(error, "during_commit");
      }
      try {
        await storage.getFile({ bucketId, fileId });
      } catch (error) {
        if (isGone(error)) return;
        throw mapAppwriteError(error, "read");
      }
      throw new StoreError("unavailable", "The file is still there");
    },
    async list({ limit, cursorAfter }) {
      const queries = [
        Query.limit(limit),
        Query.orderAsc("$createdAt"),
        ...(cursorAfter === undefined ? [] : [Query.cursorAfter(cursorAfter)]),
      ];
      try {
        const { files } = await storage.listFiles({ bucketId, queries, total: false });
        return files.map(({ $id, $createdAt }) => ({ id: $id, createdAt: $createdAt }));
      } catch (error) {
        throw mapAppwriteError(error, "read");
      }
    },
  };
}

export function createAppwriteFileStoreFromConfig(config: {
  readonly endpoint: string;
  readonly projectId: string;
  readonly apiKey: string;
}): FileStore {
  const client = new Client()
    .setEndpoint(config.endpoint)
    .setProject(config.projectId)
    .setKey(config.apiKey);
  return createAppwriteFileStore(new Storage(client) as unknown as StorageLike);
}
