export type EngineId = "gemini" | "deepl" | "cohere" | "google" | "device";

export type Tone = "auto" | "informal" | "formal";

export type TranslateRequest = {
  text: string;
  /** Source language, or undefined to let the engine detect it. */
  from?: string;
  to: string;
  tone: Tone;
  /** The user's own standing instructions, for engines that accept them. */
  instructions?: string;
  /** Terms with a fixed translation. */
  glossary?: [string, string][];
};

export type RunOptions = {
  signal?: AbortSignal;
  /** Called with the text so far while an engine streams. */
  onPartial?: (text: string) => void;
};

export class EngineError extends Error {
  constructor(
    message: string,
    /** "key": missing or rejected key. "limit": quota or rate limit. "network": could not reach it. */
    readonly kind: "key" | "limit" | "network" | "unsupported" | "other" = "other",
    /** Seconds until it is worth asking again, when the engine says so. */
    readonly wait?: number,
  ) {
    super(message);
    this.name = "EngineError";
  }
}

export const isAbort = (e: unknown) => e instanceof Error && e.name === "AbortError";
