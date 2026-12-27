import { through } from "./door";
import { request, sseJson } from "./http";
import type { Prompt } from "./gemini";
import { EngineError, type RunOptions } from "./types";

export const COHERE_MODELS = [
  { id: "command-a-translate-08-2025", title: "Command A Translate", note: "23 languages" },
  { id: "north-small-translate-1.0", title: "North Small Translate", note: "50+ languages" },
];

/** General model for word variants and explanations, which the translation-only models cannot do. */
export const COHERE_ASSISTANT_MODEL = "command-a-03-2025";

const COMMAND_A_TRANSLATE = "en fr es it de pt ja ko zh ar ru pl tr vi nl cs id uk ro el hi iw fa".split(" ");
const NORTH_SMALL_TRANSLATE = [
  ...COMMAND_A_TRANSLATE,
  ..."sq bn bg ca hr da et tl fi hu is ga lv lt ms mt no pa sr sk sl sv ta te th ur".split(" "),
];

export const cohereLanguages = (model: string) =>
  model.startsWith("north") ? NORTH_SMALL_TRANSLATE : COMMAND_A_TRANSLATE;

export async function cohereGenerate(
  { system, input, schema }: Prompt,
  config: { key: string; model: string },
  { signal, onPartial }: RunOptions = {},
): Promise<string> {
  const { url, headers } = through("cohere", config.key, "https://api.cohere.com/v2/chat", {
    Authorization: `Bearer ${config.key}`,
  });
  const response = await request("Cohere", url, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify({
      model: config.model,
      messages: [...(system ? [{ role: "system", content: system }] : []), { role: "user", content: input }],
      stream: true,
      temperature: 0.2,
      ...(schema ? { response_format: { type: "json_object", schema } } : {}),
    }),
    signal,
    timeout: 30000,
  });

  let text = "";
  for await (const event of sseJson(response)) {
    if (event.type !== "content-delta") continue;
    const delta = event.delta as { message?: { content?: { text?: string } } };
    const piece = delta.message?.content?.text;
    if (piece) {
      text += piece;
      onPartial?.(text);
    }
  }
  if (!text.trim()) throw new EngineError("Cohere returned an empty answer.");
  return text;
}
