/**
 * Encryption with a name attached: a value sealed for one place cannot be opened in another.
 * Used for cookies and for personal data in the database.
 */
import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes } from "node:crypto";
import { AppError } from "./errors.ts";

/** A separate key for each purpose, from one secret. */
export function deriveKey(secret: Buffer, salt: string, label: string): Buffer {
  return Buffer.from(hkdfSync("sha256", secret, salt, label, 32));
}

export function sealBytes(key: Buffer, name: string, content: Uint8Array): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from(name));
  const body = Buffer.concat([cipher.update(content), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString("base64url");
}

export const sealText = (key: Buffer, name: string, text: string): string =>
  sealBytes(key, name, Buffer.from(text, "utf8"));

/** Null for anything changed, shortened, re-encoded or sealed for another place or key. */
export function openBytes(key: Buffer, name: string, value: string): Buffer | null {
  try {
    const bytes = Buffer.from(value, "base64url");
    // A shortened or re-encoded value is refused before decrypting.
    if (bytes.length < 29 || bytes.toString("base64url") !== value) return null;
    const decipher = createDecipheriv("aes-256-gcm", key, bytes.subarray(0, 12), {
      authTagLength: 16,
    });
    decipher.setAAD(Buffer.from(name));
    decipher.setAuthTag(bytes.subarray(12, 28));
    return Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]);
  } catch {
    return null;
  }
}
export const openText = (key: Buffer, name: string, value: string): string | null =>
  openBytes(key, name, value)?.toString("utf8") ?? null;

/** A plain digest of a phone number or birth date can be guessed. This one needs the key. */
export function keyedDigest(key: Buffer, label: string, value: string): string {
  if (key.length < 32) throw new TypeError("keyedDigest requires a 32-byte key");
  return createHmac("sha256", key).update(`${label}\0${value}`, "utf8").digest("hex");
}

export interface FieldPlace {
  readonly table: string;
  readonly rowId: string;
  readonly column: string;
}

export interface FieldCipher {
  seal(place: FieldPlace, text: string): string;
  /** Throws when it cannot be opened. It never returns an empty value instead. */
  open(place: FieldPlace, value: string): string;
  /** The same for a file. */
  sealFile(place: FieldPlace, content: Uint8Array): string;
  openFile(place: FieldPlace, value: string): Buffer;
}

/** Sealed columns: `s1.<key version>.<data>`. Writes with the newest key, reads with any. */
export function createFieldCipher(keys: ReadonlyMap<number, Buffer>): FieldCipher {
  const versions = [...keys.keys()];
  if (
    versions.length === 0 ||
    versions.some((v) => !Number.isSafeInteger(v) || v < 1) ||
    [...keys.values()].some((k) => k.length !== 32)
  ) {
    throw new TypeError("Data keys must be numbered and 32 bytes long");
  }
  const newest = Math.max(...versions);
  const name = (p: FieldPlace, version: number) =>
    `s1:${version}:${p.table}:${p.rowId}:${p.column}`;
  const sealFile = (place: FieldPlace, content: Uint8Array) =>
    `s1.${newest}.${sealBytes(keys.get(newest)!, name(place, newest), content)}`;
  const openFile = (place: FieldPlace, value: string) => {
    const match = /^s1\.([1-9]\d{0,5})\.([A-Za-z0-9_-]+)$/.exec(value);
    const version = Number(match?.[1]);
    const key = keys.get(version);
    const content = match && key ? openBytes(key, name(place, version), match[2]!) : null;
    if (content === null) {
      throw new AppError("invalid", "A sealed value could not be opened", "seal_broken");
    }
    return content;
  };
  return {
    seal: (place, text) => sealFile(place, Buffer.from(text, "utf8")),
    open: (place, value) => openFile(place, value).toString("utf8"),
    sealFile,
    openFile,
  };
}

/** Exactly 32 bytes in base64. */
export function readKey(value: string | undefined): Buffer | null {
  if (!value || !/^[A-Za-z0-9+/_-]{43}=?$/.test(value)) return null;
  const bytes = Buffer.from(value, "base64");
  return bytes.length === 32 ? bytes : null;
}

/** The keys for personal details, from the variables of a Function. Never repeats a value. */
export function readDataKeys(input: Readonly<Record<string, string | undefined>>): {
  readonly dataKeys: ReadonlyMap<number, Buffer>;
  readonly lookupKey: Buffer;
} {
  const dataKeys = new Map<number, Buffer>();
  for (const version of [1, 2]) {
    const text = input[`ARTHAVEDA_DATA_KEY_V${version}`];
    if (!text && version > 1) continue;
    const bytes = readKey(text);
    if (!bytes) throw new AppError("invalid_env", `ARTHAVEDA_DATA_KEY_V${version} is not a key`);
    dataKeys.set(version, bytes);
  }
  const lookupKey = readKey(input.ARTHAVEDA_LOOKUP_KEY);
  if (!lookupKey) throw new AppError("invalid_env", "ARTHAVEDA_LOOKUP_KEY is not a key");
  const all = [...dataKeys.values(), lookupKey].map((key) => key.toString("hex"));
  if (new Set(all).size !== all.length) throw new AppError("invalid_env", "Keys must differ");
  return { dataKeys, lookupKey };
}
