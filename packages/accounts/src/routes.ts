import {
  parseChange,
  parseConfirm,
  parseEmpty,
  parseFinish,
  parseForget,
  parseOrderId,
  parseProfileSelect,
  parseRecovery,
  parseSignOut,
  parseStart,
  parseStop,
} from "./input.ts";
import {
  accountPdf,
  deleteAccount,
  forgetBrowser,
  linkOrder,
  newRecoveryCode,
  rememberBrowser,
  signOut,
  startNumberChange,
  stopNumberChange,
  unlinkOrder,
  viewAccount,
} from "./services/account.ts";
import { cancelSignin, signinStatus, startSignin } from "./services/challenge.ts";
import { finishSignin, recoverAccount, type FinishContext } from "./services/finish.ts";
import { listReusableProfiles, selectReusableProfile } from "./services/profiles.ts";

export interface RouteContext extends FinishContext {
  readonly body: unknown;
  /** The `[ref]` in the address, already checked for shape. */
  readonly ref: string;
}

const empty = (run: (c: RouteContext) => Promise<unknown>) => (c: RouteContext) => {
  parseEmpty(c.body);
  return run(c);
};

/** Every account endpoint. A test compares this with the route files on disk. */
export const ACCOUNT_ROUTES = {
  "POST signin/start": (c) =>
    startSignin(c.runtime, c.headers, { ...parseStart(c.body), purpose: "sign_in" }, c.setCookie),
  "GET signin/status": (c) => signinStatus(c.runtime, c.headers),
  "POST signin/finish": (c) => finishSignin(c, parseFinish(c.body)),
  "POST signin/recover": (c) => recoverAccount(c, parseRecovery(c.body)),
  "POST signin/cancel": empty((c) => cancelSignin(c.runtime, c.headers, c.setCookie)),
  "GET account": (c) => viewAccount(c.runtime, c.headers),
  "POST account/sign-out": (c) => signOut(c, parseSignOut(c.body)),
  "POST account/remember-browser": empty(rememberBrowser),
  "POST account/forget-browser": (c) => forgetBrowser(c, parseForget(c.body)),
  "POST account/recovery-code": empty(newRecoveryCode),
  "POST account/change-number": (c) => startNumberChange(c, parseChange(c.body)),
  "POST account/cancel-change": (c) => stopNumberChange(c, parseStop(c.body)),
  "POST account/delete": (c) => {
    parseConfirm(c.body);
    return deleteAccount(c);
  },
  "GET account/orders/[ref]/pdf": (c) => accountPdf(c, c.ref),
  "POST account/orders/[ref]/link": empty((c) => linkOrder(c, c.ref)),
  "POST account/orders/unlink": (c) => unlinkOrder(c, parseOrderId(c.body)),
  "GET account/profiles": (c) => listReusableProfiles(c.runtime, c.headers),
  "POST account/profiles/select": (c) =>
    selectReusableProfile(c.runtime, c.headers, parseProfileSelect(c.body)),
} satisfies Record<string, (context: RouteContext) => Promise<unknown>>;

export type AccountRouteName = keyof typeof ACCOUNT_ROUTES;
