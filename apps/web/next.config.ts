import type { NextConfig } from "next";
import { resolve } from "node:path";
import { loadEnvironment } from "./environment";

loadEnvironment(resolve(__dirname, "../../.env.local"), process.env);

// Next needs inline scripts. `unsafe-eval` is for development only.
const scripts = `'self' 'unsafe-inline'${process.env.NODE_ENV === "development" ? " 'unsafe-eval'" : ""}`;
const everywhere = [
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "no-referrer" },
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
/** Pages about one person, and the admin area. */
const privateHeaders = [
  { key: "Cache-Control", value: "private, no-store" },
  { key: "X-Robots-Tag", value: "noindex" },
  ...everywhere,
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
    const personal = [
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
      "/go/:path*",
    ].map((source) => ({
      source,
      headers: privateHeaders,
    }));
    // Files of the build are the same for everyone and need none of it.
    return [
      { source: "/((?!_next/static/).*)", headers: everywhere },
      // A made-up report is not a search result.
      { source: "/samples/:path*", headers: [{ key: "X-Robots-Tag", value: "noindex" }] },
      ...personal,
    ];
  },
};
export default config;
