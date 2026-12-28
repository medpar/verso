import type { Sense } from "./dictionary";
import { assist, type RunOptions } from "./engines";
import type { Prompt } from "./engines/gemini";
import {
  explainPrompt,
  objectsIn,
  phrasePrompt,
  rewritePrompt,
  waysPrompt,
  wordPrompt,
  type Pair,
  type Rewrite,
  type Turn,
} from "./prompts";
import { settings } from "./settings";
import type { Range } from "./text";

export { REASONS, REWRITES, type Rewrite, type Turn } from "./prompts";

/** Another way to say something. `full` is the sentence around it, already adjusted. */
export type Option = { text: string; note?: string; reason?: Rewrite; full?: string };

async function streamList<T>(prompt: Prompt, onItems: (items: T[]) => void, signal?: AbortSignal): Promise<T[]> {
  let shown = 0;
  const answer = await assist(prompt, {
    signal,
    onPartial(text) {
      const items = objectsIn<T>(text);
      if (items.length > shown) onItems(items);
      shown = items.length;
    },
  });
  const items = objectsIn<T>(answer);
  onItems(items);
  return items;
}

/** Other ways to say one part of a translation. With `reasons`, one for each of them. */
export const phraseOptions = (
  pair: Pair,
  sentence: string,
  part: Range,
  wish: string,
  reasons: readonly Rewrite[],
  onItems: (items: Option[]) => void,
  signal: AbortSignal,
) => streamList(phrasePrompt(pair, sentence, part, wish, settings, reasons), onItems, signal);

/** Three versions of a whole text. */
export const otherWays = (pair: Pair, current: string, onItems: (items: Option[]) => void, signal: AbortSignal) =>
  streamList(waysPrompt(pair, current, settings), onItems, signal);

/** Rewrites a text in its own language. */
export const rewrite = (
  text: string,
  language: string,
  how: string,
  original: string | undefined,
  options: RunOptions,
): Promise<string> => assist(rewritePrompt(text, language, how, original, settings), options).then((t) => t.trim());

/** Answers a question about a translation, or explains it when there is no question. */
export const explain = (
  pair: Pair,
  text: string,
  question: string,
  before: Turn[],
  options: RunOptions,
): Promise<string> => assist(explainPrompt(pair, text, question, before, settings), options);

/** A dictionary entry for a word or a short expression. */
export const wordCard = (pair: Pair, onItems: (items: Sense[]) => void, signal: AbortSignal): Promise<Sense[]> =>
  streamList(wordPrompt(pair, settings), onItems, signal);

/** What was said in a recording. */
export const transcribe = (audio: { data: string; mime_type: string }, signal?: AbortSignal) =>
  assist(
    {
      system:
        "Write down exactly what is said, in the language it is said in, with punctuation. Reply with the words alone. If nothing is said, reply with …",
      input: "Transcribe this recording.",
      media: { type: "audio", ...audio },
    },
    { signal },
  ).then((t) => (t.trim() === "…" ? "" : t.trim()));
