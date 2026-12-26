/** Small request rules shared by the admin area and guest orders. */
import { AppError } from "./errors.ts";

export function readCookie(headers: Headers, name: string): string | null {
  for (const part of (headers.get("cookie") ?? "").split(";")) {
    const at = part.indexOf("=");
    if (at > 0 && part.slice(0, at).trim() === name) return part.slice(at + 1).trim();
  }
  return null;
}

export function cookieHeader(
  name: string,
  value: string,
  maxAgeSeconds: number,
  sameSite: "Strict" | "Lax",
): string {
  return `${name}=${value}; Path=/; Max-Age=${maxAgeSeconds}; HttpOnly; Secure; SameSite=${sameSite}`;
}

/** True only for JSON sent by our own page: exact origin and our own header. */
export function isOwnJsonRequest(headers: Headers, origin: string, ownHeader: string): boolean {
  const site = headers.get("sec-fetch-site");
  const type = (headers.get("content-type") ?? "").split(";")[0]!.trim().toLowerCase();
  return (
    headers.get("origin") === origin &&
    (site === null || site === "same-origin") &&
    type === "application/json" &&
    headers.get(ownHeader) === "1"
  );
}

const refused = () => new AppError("invalid_request", "The request body was refused");

/** The body exactly as sent. Reading stops as soon as the limit is passed. */
export async function readLimitedBody(request: Request, maxBytes: number): Promise<Buffer> {
  if (Number(request.headers.get("content-length") ?? 0) > maxBytes) throw refused();
  const chunks: Uint8Array[] = [];
  let size = 0;
  if (request.body) {
    for await (const chunk of request.body as unknown as AsyncIterable<Uint8Array>) {
      size += chunk.byteLength;
      if (size > maxBytes) throw refused();
      chunks.push(chunk);
    }
  }
  return Buffer.concat(chunks);
}

/** An empty body counts as `{}`. */
export async function readLimitedJson(request: Request, maxBytes: number): Promise<unknown> {
  const body = await readLimitedBody(request, maxBytes);
  if (body.length === 0) return {};
  try {
    return JSON.parse(body.toString("utf8")) as unknown;
  } catch {
    throw refused();
  }
}

/** What an endpoint gives back when its answer is a file and not JSON. */
export class DownloadFile {
  readonly name: string;
  readonly bytes: Uint8Array;
  constructor(name: string, bytes: Uint8Array) {
    if (!/^[A-Za-z0-9-]{1,100}\.pdf$/.test(name)) throw new AppError("invalid", "Bad file name");
    this.name = name;
    this.bytes = bytes;
  }
}

export function downloadResponse(file: DownloadFile, base: Readonly<Record<string, string>>) {
  const headers = new Headers(base);
  headers.set("Content-Type", "application/pdf");
  headers.set("Content-Length", String(file.bytes.length));
  headers.set("Content-Disposition", `attachment; filename="${file.name}"`);
  headers.set("Content-Security-Policy", "default-src 'none'; sandbox");
  return new Response(new Uint8Array(file.bytes), { status: 200, headers });
}

/** A person pressed a link, as opposed to a script that asked. */
export const isPageVisit = (headers: Headers) =>
  headers.get("sec-fetch-mode") === "navigate" ||
  (headers.get("accept") ?? "").includes("text/html");

/** Then they see a page that says what happened, and never a bare code. */
export function backToPage(path: string, code: string, base: Readonly<Record<string, string>>) {
  const headers = new Headers(base);
  headers.set("Location", `${path}?pdf=${code}`);
  return new Response(null, { status: 303, headers });
}

/** An IPv6 address counts by its /64 network. */
export function networkOf(address: string): string {
  const value = address.trim().toLowerCase().split("%")[0]!;
  if (!value.includes(":")) return value;
  // An IPv4 address written as IPv6 counts as itself.
  const mapped = /(\d{1,3}(\.\d{1,3}){3})$/.exec(value);
  if (mapped) return mapped[1]!;
  const [head, tail] = value.split("::");
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const gap = tail === undefined ? 0 : Math.max(8 - left.length - right.length, 0);
  return [...left, ...Array<string>(gap).fill("0"), ...right]
    .slice(0, 4)
    .map((group) => group.replace(/^0+(?=.)/, ""))
    .join(":");
}
