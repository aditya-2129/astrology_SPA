import { createHmac, randomBytes } from "node:crypto";
import { digest } from "./canonical.ts";

export type RowIdPrefix =
  | "ord_"
  | "job_"
  | "ctr_"
  | "mig_"
  | "set_"
  | "rpt_"
  | "rrv_"
  | "frm_"
  | "rdf_"
  | "pdt_"
  | "aud_"
  | "adm_"
  | "cus_"
  | "bpr_"
  | "con_"
  | "tok_"
  | "sgn_"
  | "acc_"
  | "aor_"
  | "aep_"
  | "cpl_"
  | "cal_"
  | "pus_"
  | "irl_"
  | "knl_"
  | "cnt_"
  | "pag_"
  | "pct_"
  | "prd_"
  | "prv_";

const ROW_ID_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,35}$/;

export function rowIdFrom(prefix: RowIdPrefix, value: string): string {
  if (!value) {
    throw new TypeError("rowIdFrom requires a non-empty value");
  }
  return `${prefix}${digest(value).slice(0, 32)}`;
}

export function hmacDigest(key: string, value: string): string {
  if (!key) {
    throw new TypeError("hmacDigest requires a non-empty key");
  }
  return createHmac("sha256", key).update(value, "utf8").digest("hex");
}

export function isValidRowId(id: string): boolean {
  return ROW_ID_PATTERN.test(id);
}

export interface IdSource {
  randomHex(bytes: number): string;
  randomId(): string;
}

export const defaultIdSource: IdSource = {
  randomHex(bytes: number): string {
    return randomBytes(bytes).toString("hex");
  },
  randomId(): string {
    return randomBytes(16).toString("hex");
  },
};

export function createSeededIdSource(seed: string): IdSource {
  let counter = 0;
  return {
    randomHex(bytes: number): string {
      if (!Number.isInteger(bytes) || bytes <= 0) {
        throw new RangeError("bytes must be a positive integer");
      }
      let hex = "";
      while (hex.length < bytes * 2) {
        counter += 1;
        hex += digest(`${seed}:${counter}`);
      }
      return hex.slice(0, bytes * 2);
    },
    randomId(): string {
      counter += 1;
      return `id_${digest(`${seed}:${counter}`).slice(0, 29)}`;
    },
  };
}
