/**
 * The real connections. Only the operator's script may import them: the website and the Functions
 * never do. See docs/phase-10/implementation-plan.md section 5.
 */
export { createGeminiSender } from "./gemini.ts";
export { createGroqSender } from "./groq.ts";
export type { FetchLike, LiveOptions } from "./shared.ts";
