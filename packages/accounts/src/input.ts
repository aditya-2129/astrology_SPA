/** Strict request bodies. Unknown fields are refused, and nothing typed is ever repeated back. */
import { isPlainObject, normalizePhone } from "@arthaveda/core";
import type { FinishBody, ProfileSelectBody } from "./contract.ts";
import { AccountError } from "./errors.ts";

const refuse = () => new AccountError("invalid_request");

function fields(value: unknown, names: readonly string[]): Record<string, unknown> {
  if (!isPlainObject(value)) throw refuse();
  const keys = Object.keys(value);
  if (keys.length !== names.length || !names.every((n) => Object.hasOwn(value, n))) throw refuse();
  return value;
}

function text(value: unknown, max: number): string {
  if (typeof value !== "string" || value.length > max) throw refuse();
  return value;
}

function phone(value: unknown): string {
  const result = normalizePhone(text(value, 200));
  if (!result.ok) throw new AccountError(result.reason);
  return result.e164;
}

export const parseStart = (body: unknown) => ({ phone: phone(fields(body, ["phone"]).phone) });

export function parseChange(body: unknown) {
  const top = fields(body, ["phone", "code"]);
  return { phone: phone(top.phone), code: text(top.code, 200) };
}

export const parseRecovery = (body: unknown) => text(fields(body, ["code"]).code, 200);

export function parseFinish(body: unknown): FinishBody {
  if (isPlainObject(body) && body.choice === "continue") {
    fields(body, ["choice"]);
    return { choice: "continue" };
  }
  const top = fields(body, ["choice", "noticeVersion", "agree"]);
  if (top.choice !== "new") throw refuse();
  if (top.agree !== true) throw new AccountError("agreement_missing");
  return { choice: "new", noticeVersion: text(top.noticeVersion, 64), agree: true };
}

export function parseEmpty(body: unknown): void {
  fields(body, []);
}

export function parseConfirm(body: unknown): void {
  if (fields(body, ["confirm"]).confirm !== true) throw refuse();
}

function oneOf<T extends string>(value: unknown, allowed: readonly T[]): T {
  if (!allowed.includes(value as T)) throw refuse();
  return value as T;
}

export function parseStop(body: unknown) {
  const { withoutCode } = fields(body, ["withoutCode"]);
  if (typeof withoutCode !== "boolean") throw refuse();
  return { withoutCode };
}

export function parseSignOut(body: unknown) {
  const top = fields(body, ["scope", "forget"]);
  if (typeof top.forget !== "boolean") throw refuse();
  return { scope: oneOf(top.scope, ["here", "everywhere"]), forget: top.forget };
}

export const parseForget = (body: unknown) =>
  oneOf(fields(body, ["scope"]).scope, ["this", "others"]);

export function parseOrderId(body: unknown): string {
  const id = text(fields(body, ["order"]).order, 36);
  if (!/^[A-Za-z0-9_]{1,36}$/.test(id)) throw refuse();
  return id;
}

export function parseProfileSelect(body: unknown): ProfileSelectBody {
  if (!isPlainObject(body)) throw refuse();
  const keys = Object.keys(body);
  if (keys.some((k) => k !== "selection" && k !== "product")) throw refuse();
  if (!Object.hasOwn(body, "selection")) throw refuse();
  const selection = text(body.selection, 1024);
  if (!/^[A-Za-z0-9_-]{16,1024}$/.test(selection)) throw refuse();
  if (body.product === undefined) return { selection };
  const product = text(body.product, 100);
  if (!/^[a-z0-9][a-z0-9-]{0,99}$/.test(product)) throw refuse();
  return { selection, product };
}
