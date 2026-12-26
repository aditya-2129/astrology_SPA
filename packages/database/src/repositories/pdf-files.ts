/**
 * The PDF of a report as an encrypted file. The file is saved first and the row names it only
 * afterwards, so a row never points to nothing. The ID follows from the report, so whoever tries
 * again finds what is there. See docs/phase-12/implementation-plan.md section 9.
 */
import { createHash } from "node:crypto";
import { AppError, isPlainObject, isStoreError, keyedDigest } from "@arthaveda/core";
import type { FileStore } from "../store/files.ts";
import type { Row } from "../store/port.ts";
import type { PersonalKeys } from "./birth-details.ts";

const PLACE = { table: "reports", column: "pdfFile" } as const;
const TRIES = 3;

export const pdfFileId = (reportId: string) => reportId.replace(/^rpt_/, "pdf_");
/** The report a file belongs to. Null: not one of ours. */
export const reportOfFile = (fileId: string) =>
  /^pdf_[0-9a-f]{32}$/.test(fileId) ? fileId.replace(/^pdf_/, "rpt_") : null;

/** With a key, so that nobody can try out names and births against it. */
const checksumOf = (keys: PersonalKeys, pdf: Uint8Array) =>
  keyedDigest(keys.lookupKey, "pdf", createHash("sha256").update(pdf).digest("hex"));

const seal = (keys: PersonalKeys, reportId: string, pdf: Uint8Array) =>
  JSON.stringify({ schema: 1, sealed: keys.cipher.sealFile({ ...PLACE, rowId: reportId }, pdf) });

/** Null for anything changed, shortened, or sealed for another report. */
function open(keys: PersonalKeys, reportId: string, content: string): Buffer | null {
  try {
    const file = JSON.parse(content) as unknown;
    if (!isPlainObject(file) || file.schema !== 1 || typeof file.sealed !== "string") return null;
    return keys.cipher.openFile({ ...PLACE, rowId: reportId }, file.sealed);
  } catch {
    return null;
  }
}

export interface SavedPdf {
  readonly fileId: string;
  readonly checksum: string;
  readonly sizeBytes: number;
}

/**
 * Saved, and read back once to prove it. A file that is there already is used when it is the same
 * PDF. Anything else under this ID is a broken upload, and only this ID is replaced.
 */
export async function savePdf(
  deps: { readonly files: FileStore; readonly keys: PersonalKeys },
  reportId: string,
  pdf: Uint8Array,
): Promise<SavedPdf> {
  const { files, keys } = deps;
  const fileId = pdfFileId(reportId);
  const checksum = checksumOf(keys, pdf);
  const content = seal(keys, reportId, pdf);
  for (let attempt = 1; attempt <= TRIES; attempt += 1) {
    try {
      await files.create(fileId, content);
    } catch (error) {
      const isPerhapsThere =
        isStoreError(error) && (error.code === "conflict" || error.code === "unknown_outcome");
      if (!isPerhapsThere) throw error;
    }
    const saved = await files.read(fileId);
    const again = saved === null ? null : open(keys, reportId, saved);
    if (again && checksumOf(keys, again) === checksum) {
      return { fileId, checksum, sizeBytes: pdf.length };
    }
    // An unfinished upload cannot be read, but still holds the ID.
    await files.remove(fileId);
  }
  throw new AppError("unavailable", "The PDF could not be saved", "pdf_not_saved");
}

/**
 * The PDF that a row names. `pdf_lost`: it is not there, or is not the one that was saved. It can
 * then be made again from the report.
 */
export async function openPdf(
  deps: { readonly files: FileStore; readonly keys: PersonalKeys },
  row: Row,
): Promise<Buffer> {
  const lost = () => new AppError("invalid", "The PDF cannot be read", "pdf_lost");
  if (row.pdfFileId !== pdfFileId(row.$id) || typeof row.pdfChecksum !== "string") throw lost();
  const content = await deps.files.read(pdfFileId(row.$id));
  const pdf = content === null ? null : open(deps.keys, row.$id, content);
  if (!pdf || pdf.length !== row.sizeBytes || checksumOf(deps.keys, pdf) !== row.pdfChecksum) {
    throw lost();
  }
  return pdf;
}
