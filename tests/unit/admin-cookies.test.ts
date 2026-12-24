import { describe, expect, it } from "vitest";
import {
  cookieNames,
  open,
  readCookie,
  seal,
  serializeCookie,
} from "../../packages/admin/src/cookies.ts";

const secret = Buffer.alloc(32, 1);

describe("sealed cookies", () => {
  it("opens only with the same key and name, and hides its content", () => {
    const value = seal(secret, "one", { v: 1, secret: "made-up-session-value" });
    expect(value).not.toContain("made-up");
    expect(Buffer.from(value, "base64url").toString()).not.toContain("made-up");
    expect(open(secret, "one", value)).toMatchObject({ secret: "made-up-session-value" });
    expect(open(secret, "two", value)).toBeNull();
    expect(open(Buffer.alloc(32, 2), "one", value)).toBeNull();
    expect(open(secret, "one", value.slice(0, -4))).toBeNull();
    expect(open(secret, "one", `${value}A`)).toBeNull();
    expect(open(secret, "one", "")).toBeNull();
    expect(open(secret, "one", seal(secret, "one", { v: 2 }))).toBeNull();
    expect(seal(secret, "one", { v: 1 })).not.toBe(seal(secret, "one", { v: 1 }));
  });

  it("uses a __Host- name with Appwrite and another in simulation", () => {
    expect(cookieNames("appwrite")).toEqual({
      session: "__Host-av_admin",
      device: "__Host-av_admin_device",
    });
    expect(cookieNames("simulated").session).toBe("av_admin_sim");
    expect(serializeCookie("__Host-av_admin", "x", 60)).toBe(
      "__Host-av_admin=x; Path=/; Max-Age=60; HttpOnly; Secure; SameSite=Strict",
    );
  });

  it("reads the exact name from a cookie header", () => {
    const headers = new Headers({ cookie: "xav=1; av=2; av_more=3" });
    expect(readCookie(headers, "av")).toBe("2");
    expect(readCookie(headers, "missing")).toBeNull();
  });
});
