import { through } from "./door";
import { request, sseJson } from "./http";
import { noteCall, rest } from "./limits";
import { EngineError, type RunOptions } from "./types";

export const GEMINI_MODELS = [
  { id: "gemini-3.5-flash-lite", title: "3.5 Flash-Lite", note: "fastest" },
  { id: "gemini-3.1-flash-lite", title: "3.1 Flash-Lite", note: "cheapest" },
  { id: "gemini-helium", title: "Helium", note: "best quality, takes several seconds" },
];

/** A picture or a recording, as base64. */
export type Media = { type: "image" | "audio"; data: string; mime_type: string };

export type Prompt = {
  system: string;
  input: string;
  schema?: Record<string, unknown>;
  media?: Media;
  /** Worth a second or two of thought, for answers that have to be right rather than instant. */
  think?: boolean;
};

const URL = "https://generativelanguage.googleapis.com/v1beta/interactions?alt=sse";

/**
 * Streams one answer. Without a key it goes through the server of the private copy, which has one.
 * Little thinking and no server-side storage: this is for short, fast answers.
 */
export async function geminiGenerate(
  { system, input, schema, media, think }: Prompt,
  config: { key: string; model: string },
  { signal, onPartial }: RunOptions = {},
): Promise<string> {
  const { url, headers } = through("gemini", config.key, URL, { "x-goog-api-key": config.key });
  noteCall("gemini");
  const response = await request("Gemini", url, {
    method: "POST",
    // An `Api-Revision` header would make browsers block the request.
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify({
      model: config.model,
      system_instruction: system,
      input: media ? [media, { type: "text", text: input }] : input,
      stream: true,
      store: false,
      generation_config: { thinking_level: think ? "medium" : "minimal" },
      ...(schema ? { response_format: { type: "text", mime_type: "application/json", schema } } : {}),
    }),
    signal,
    timeout: 60000,
  }).catch((e) => {
    if (e instanceof EngineError && e.kind === "limit") rest("gemini", e.wait ?? 20);
    throw e;
  });

  let text = "";
  for await (const event of sseJson(response)) {
    if (event.event_type === "error") {
      const error = event.error as { message?: string } | undefined;
      throw new EngineError(`Gemini: ${error?.message ?? "the answer was interrupted"}`);
    }
    const delta = event.event_type === "step.delta" ? (event.delta as { type?: string; text?: string }) : undefined;
    if (delta?.type === "text" && delta.text) {
      text += delta.text;
      onPartial?.(text);
    }
  }
  if (!text.trim()) throw new EngineError("Gemini returned an empty answer.");
  return text;
}
