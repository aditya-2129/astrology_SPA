/** A made-up writer that copies: each sentence as it is, and nothing to report. */
import {
  createSimulatedAiSender,
  type AiProvider,
  type AiRequest,
  type SimulatedAiOptions,
} from "@arthaveda/writing";

interface Input {
  readonly task: string;
  readonly language?: string;
  readonly statements?: readonly { readonly id: string; readonly text: string }[];
}

export function copiedAnswer(request: AiRequest): string {
  const { task, language, statements = [] } = JSON.parse(request.input) as Input;
  if (task === "hello") return JSON.stringify({ schema: 1, task, understood: true });
  if (task === "second_reading") return JSON.stringify({ schema: 1, task, findings: [] });
  const sentences = statements.flatMap(({ id, text }) =>
    text.split(/(?<=[.!?।])\s+/u).map((sentence) => ({ text: sentence, uses: [id] })),
  );
  return JSON.stringify({ schema: 1, task, language, sentences });
}

export const copyingSender = (provider: AiProvider, over: Partial<SimulatedAiOptions> = {}) =>
  createSimulatedAiSender({ provider, answer: copiedAnswer, ...over });
