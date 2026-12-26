/** Starts the program for one PDF, and stops it at its limits. */
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { isPdfProblem, pdfError } from "./errors.ts";

/** Nothing listens here, so whatever wants to load something fails at once. */
const NOWHERE = "http://127.0.0.1:9";
export function programEnvironment(): Record<string, string> {
  const { SystemRoot, TEMP, TMP } = process.env;
  return {
    TZ: "UTC",
    HTTP_PROXY: NOWHERE,
    HTTPS_PROXY: NOWHERE,
    ALL_PROXY: NOWHERE,
    http_proxy: NOWHERE,
    https_proxy: NOWHERE,
    all_proxy: NOWHERE,
    // Windows cannot start a program or find a folder for temporary files without these.
    ...(process.platform === "win32" && SystemRoot
      ? { SystemRoot, ...(TEMP ? { TEMP } : {}), ...(TMP ? { TMP } : {}) }
      : {}),
  };
}

/** Linux tells it. Elsewhere the size of the data and the time are the limits. */
function memoryOf(pid: number): number {
  try {
    const kilobytes = /^VmRSS:\s+(\d+) kB$/m.exec(readFileSync(`/proc/${pid}/status`, "utf8"));
    return Number(kilobytes?.[1] ?? 0) * 1024;
  } catch {
    return 0;
  }
}

export interface ProgramLimits {
  readonly timeMs: number;
  readonly memoryBytes: number;
  readonly answerBytes: number;
}

export function runProgram(
  program: string,
  message: object,
  limits: ProgramLimits,
  readMemory: (pid: number) => number = memoryOf,
): Promise<{ readonly kind: "P" | "T"; readonly content: Buffer }> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ["--max-old-space-size=128", program], {
      env: programEnvironment(),
      stdio: ["pipe", "ignore", "ignore", "pipe"],
      windowsHide: true,
    });
    const parts: Buffer[] = [];
    let size = 0;
    let problem: Parameters<typeof pdfError>[0] | null = null;
    const stop = (why: Parameters<typeof pdfError>[0]) => {
      problem ??= why;
      child.kill("SIGKILL");
    };
    const timer = setTimeout(() => stop("pdf_too_slow"), limits.timeMs);
    const watch = setInterval(() => {
      if (child.pid && readMemory(child.pid) > limits.memoryBytes) stop("pdf_too_much_memory");
    }, 50);
    const end = () => {
      clearTimeout(timer);
      clearInterval(watch);
    };
    child.on("error", () => {
      end();
      reject(pdfError("pdf_stopped"));
    });
    // It may be stopped while it still reads.
    child.stdin!.on("error", () => undefined);
    child.stdin!.end(JSON.stringify(message));
    child.stdio[3]!.on("data", (part: Buffer) => {
      size += part.length;
      if (size > limits.answerBytes + 1) return stop("pdf_too_large");
      parts.push(part);
    });
    child.on("close", (code) => {
      end();
      if (problem) return reject(pdfError(problem));
      const answer = Buffer.concat(parts);
      const kind = answer.subarray(0, 1).toString();
      const content = answer.subarray(1);
      if (kind === "E") {
        const said = content.toString();
        return reject(pdfError(isPdfProblem(said) ? said : "pdf_not_made"));
      }
      if (code !== 0 || (kind !== "P" && kind !== "T")) return reject(pdfError("pdf_stopped"));
      resolve({ kind, content });
    });
  });
}
