import type { NextConfig } from "next";
import { resolve } from "node:path";
import { loadEnvironment } from "./environment";

loadEnvironment(resolve(__dirname, "../../.env.local"), process.env);

const config: NextConfig = { devIndicators: false, poweredByHeader: false };
export default config;
