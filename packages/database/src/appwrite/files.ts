import { Client, Query, Storage } from "node-appwrite";
import { InputFile } from "node-appwrite/file";
import { StoreError } from "@arthaveda/core";
import type { FileStore } from "../store/files.ts";
import { mapAppwriteError } from "./errors.ts";

export const PRIVATE_FILES_BUCKET_ID = "private-files";
/** The store takes only a few kinds of files, and it cannot look into this one. */
const FILE_NAME = "report.json";

export interface StorageLike {
  readonly client: {
    readonly config: { readonly endpoint: string; readonly project: string };
    call(
      method: string,
      url: URL,
      headers: Record<string, string>,
      params: Record<string, unknown>,
      responseType: string,
    ): Promise<unknown>;
  };
  createFile(params: {
    bucketId: string;
    fileId: string;
    file: InputFile;
    permissions?: string[];
  }): Promise<unknown>;
  getFile(params: { bucketId: string; fileId: string }): Promise<unknown>;
  deleteFile(params: { bucketId: string; fileId: string }): Promise<unknown>;
  listFiles(params: {
    bucketId: string;
    queries?: string[];
    total?: boolean;
  }): Promise<{ files: { $id: string; $createdAt: string }[] }>;
}

/** Only Appwrite's own words count. A page of something in between says nothing about our file. */
const isGone = (error: unknown) =>
  (error as { type?: unknown } | null)?.type === "storage_file_not_found";
/** A missing bucket is a mistake in the setup and never "no such file". */
const isBucketMissing = (error: unknown) =>
  (error as { type?: unknown } | null)?.type === "storage_bucket_not_found";

export function createAppwriteFileStore(
  storage: StorageLike,
  bucketId: string = PRIVATE_FILES_BUCKET_ID,
): FileStore {
  const { client } = storage;
  /**
   * The SDK's own download unpacks JSON, and stops at a file that is cut off. As text it hands
   * over exactly what is stored, and an answer with an error stays an error.
   */
  async function download(fileId: string): Promise<string> {
    const path = `/storage/buckets/${encodeURIComponent(bucketId)}/files/${encodeURIComponent(fileId)}/download`;
    const headers = { "X-Appwrite-Project": client.config.project, accept: "*/*" };
    const url = new URL(client.config.endpoint + path);
    const text = await client.call("get", url, headers, {}, "text");
    // Our files start with a bracket, also broken ones. This is a web page in place of the file.
    if (typeof text !== "string" || text.trimStart().startsWith("<")) {
      throw new StoreError("unavailable", "The answer is not a file");
    }
    return text;
  }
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
        return await download(fileId);
      } catch (error) {
        if (isBucketMissing(error)) throw bucketMissing();
        if (isGone(error)) return null;
        const known = mapAppwriteError(error, "read");
        throw known.code === "not_found" ? new StoreError("unavailable", known.message) : known;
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
