/**
 * A program of its own, started once for each PDF. It gets no keys, no internet address that
 * works and an empty folder. That is care and not a wall: what really protects is that template,
 * fonts and libraries are pinned by checksum. It takes one message on its standard input and answers on channel 3,
 * so nothing a library prints can get into the answer.
 *
 * The first byte of an answer says what follows: `P` a PDF, `T` the pages as JSON, `E` a code.
 */
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { hasAllLetters, lettersOf, textsOf } from "./letters.ts";

interface RenderJob {
  readonly kind: "render";
  readonly template: string;
  readonly templateSha256: string;
  readonly fonts: readonly {
    readonly path: string;
    readonly file: string;
    readonly sha256: string;
  }[];
  /** The data as JSON text. It goes to the renderer as a value and is never code. */
  readonly data: string;
}
interface ReadJob {
  readonly kind: "read";
  /** Base64. */
  readonly pdf: string;
}

const CHANNEL = 3;
function answer(kind: "P" | "T" | "E", content: Uint8Array | string): void {
  const bytes = Buffer.concat([Buffer.from(kind), Buffer.from(content as Uint8Array)]);
  for (let at = 0; at < bytes.length;) {
    try {
      at += writeSync(CHANNEL, bytes, at);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EAGAIN") throw error;
    }
  }
}

function checked(path: string, sha256: string): Buffer | null {
  const bytes = readFileSync(path);
  return createHash("sha256").update(bytes).digest("hex") === sha256 ? bytes : null;
}

async function render(job: RenderJob): Promise<void> {
  const template = checked(job.template, job.templateSha256);
  const fonts = job.fonts.map(({ path, sha256 }) => checked(path, sha256));
  if (!template || fonts.some((font) => font === null)) return answer("E", "pdf_font_changed");
  const own = fonts.map((bytes, at) => ({ file: job.fonts[at]!.file, letters: lettersOf(bytes!) }));
  if (!hasAllLetters(textsOf(job.data), own)) {
    return answer("E", "pdf_letter_missing");
  }
  const { NodeCompiler } = await import("@myriaddreamin/typst-ts-node-compiler");
  const workspace = mkdtempSync(join(tmpdir(), "report-"));
  try {
    const compiler = NodeCompiler.create({
      workspace,
      fontArgs: [{ fontBlobs: fonts as Buffer[] }],
    });
    const made = compiler.compile({
      mainFileContent: template.toString("utf8"),
      inputs: { data: job.data },
    });
    // A missing font is only a warning, and would give a PDF without words.
    if (!made.result || made.hasError() || made.takeWarnings()) return answer("E", "pdf_not_made");
    let pdf: Buffer;
    try {
      // This kind refuses a letter without a shape. The plain kind prints an empty box.
      pdf = compiler.pdf(made.result, { pdfStandard: "ua-1" as never });
    } catch {
      return answer("E", "pdf_letter_missing");
    }
    answer("P", pdf);
  } finally {
    rmSync(workspace, { recursive: true, force: true });
  }
}

async function read(job: ReadJob): Promise<void> {
  const { PDFiumLibrary } = await import("@hyzyla/pdfium");
  const library = await PDFiumLibrary.init();
  const document = await library.loadDocument(Buffer.from(job.pdf, "base64"));
  answer("T", JSON.stringify([...document.pages()].map((page) => page.getText())));
  document.destroy();
  library.destroy();
}

try {
  const job = JSON.parse(readFileSync(0, "utf8")) as RenderJob | ReadJob;
  await (job.kind === "render" ? render(job) : read(job));
} catch {
  // Never the message: it could hold words of the report.
  answer("E", "pdf_not_made");
}
