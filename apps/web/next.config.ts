import type { NextConfig } from "next";
import { resolve } from "node:path";
import { loadEnvironment } from "./environment";

loadEnvironment(resolve(__dirname, "../../.env.local"), process.env);

// Next needs inline scripts. `unsafe-eval` is for development only.
const scripts = `'self' 'unsafe-inline'${process.env.NODE_ENV === "development" ? " 'unsafe-eval'" : ""}`;
const privateHeaders = [
  { key: "Cache-Control", value: "private, no-store" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "no-referrer" },
  { key: "X-Robots-Tag", value: "noindex" },
  {
    key: "Content-Security-Policy",
    value: [
      "default-src 'self'",
      `script-src ${scripts}`,
      "style-src 'self' 'unsafe-inline'",
      "frame-ancestors 'none'",
      "base-uri 'none'",
      "form-action 'self'",
      "object-src 'none'",
    ].join("; "),
  },
];

const config: NextConfig = {
  devIndicators: false,
  poweredByHeader: false,
  // The page with all parts, /design, exists only while developing.
  pageExtensions: ["tsx", "ts", ...(process.env.NODE_ENV === "development" ? ["dev.tsx"] : [])],
  transpilePackages: [
    "@arthaveda/accounts",
    "@arthaveda/admin",
    "@arthaveda/checkout",
    "@arthaveda/core",
    "@arthaveda/database",
    "@arthaveda/places",
  ],
  serverExternalPackages: ["node-appwrite"],
  async headers() {
    return [
      "/admin",
      "/api/language",
      "/admin/:path*",
      "/api/admin/:path*",
      "/order/:path*",
      "/my-order/:path*",
      "/api/checkout/:path*",
      "/api/orders/:path*",
      "/sign-in",
      "/account",
      "/account/:path*",
      "/api/signin/:path*",
      "/api/account/:path*",
    ].map((source) => ({
      source,
      headers: privateHeaders,
    }));
  },
};
export default config;
