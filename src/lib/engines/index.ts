import { deviceReady, deviceSupports, deviceTranslate } from "../device";
import { baseCode, languageName } from "../languages";
import { settings, type KeyedEngine } from "../settings";
import { splitText } from "../text";
import { COHERE_ASSISTANT_MODEL, cohereGenerate, cohereLanguages } from "./cohere";
import { deeplSupports, deeplTranslate } from "./deepl";
import { geminiGenerate, type Prompt } from "./gemini";
import { served } from "./door";
import { full, resting } from "./limits";
import { googleMany, googleRests, googleTranslate, type DictionaryEntry } from "./google";
import { translationInstructions, translationMessage } from "./prompt";
import { EngineError, isAbort, type EngineId, type RunOptions, type TranslateRequest } from "./types";

export * from "./types";

export const ENGINE_NAMES: Record<EngineId, string> = {
  gemini: "Gemini",
  deepl: "DeepL",
  cohere: "Cohere",
  google: "Google",
  device: "On this device",
};

export const KEY_PAGES: Record<KeyedEngine, string> = {
  gemini: "https://aistudio.google.com/apikey",
  deepl: "https://www.deepl.com/your-account/keys",
  cohere: "https://dashboard.cohere.com/api-keys",
  google: "https://console.cloud.google.com/apis/credentials",
};

/** Google and the on-device engine work without a key. The private copy has keys on its server: see account.ts. */
export const hasKey = (id: EngineId) => id === "device" || id === "google" || !!settings.keys[id] || served(id);

/** Google with a key, which does not pause. */
export const googleHasKey = () => !!settings.keys.google || served("google");

/** Switched on and with what it needs. An engine that is off gets nothing at all, not even a word to look up. */
export const turnedOn = (id: EngineId) => hasKey(id) && settings.engines.some((e) => e.id === id && e.mode !== "off");

/** False when the person keeps everything on this device. */
export const online = () => settings.engines.some(({ id }) => id !== "device" && turnedOn(id));

export function supports(id: EngineId, from: string, to: string): boolean {
  if (id === "deepl") return deeplSupports(to) && deeplSupports(from) && baseCode(from) !== baseCode(to);
  if (id === "cohere") return cohereLanguages(settings.cohereModel).includes(baseCode(to));
  if (id === "device") return deviceSupports(from, to);
  return true;
}

export const paid = (id: EngineId) =>
  id === "gemini" ? settings.geminiPlan === "paid" : id !== "google" || googleHasKey();

/**
 * Engines that can do this direction right now, best first. `mode` narrows them to the ones that run as you type, where
 * one that has no requests left this minute goes behind the other online ones.
 */
export function usable(from: string, to: string, mode?: "live"): EngineId[] {
  const able = matching(from, to, mode);
  if (!mode) return able;
  const later = able.filter((id) => full(id, paid(id)));
  const now = able.filter((id) => !later.includes(id) && !resting(id));
  return now.some((id) => id !== "device") ? now : [...later.filter((id) => !resting(id)), ...now];
}

const matching = (from: string, to: string, mode?: "live"): EngineId[] =>
  settings.engines
    .filter(({ id, mode: m }) => (!mode || m === mode) && turnedOn(id) && supports(id, from, to))
    .map(({ id }) => id)
    .filter((id) => (id === "device" ? deviceReady(from, to) : id !== "google" || googleHasKey() || !googleRests()));

export type Translation = {
  text: string;
  /** What only some engines tell. */
  extra?: { alternatives: string[]; dictionary: DictionaryEntry[]; correction?: string; reading?: string };
};

export async function translateWith(
  id: EngineId,
  req: TranslateRequest & { from: string },
  options: RunOptions = {},
): Promise<Translation> {
  const { keys } = settings;
  switch (id) {
    case "device":
      return { text: (await deviceTranslate([req.text], req.from, req.to))![0] };
    case "google": {
      const { text, ...extra } = await googleTranslate(req.text, req.from, req.to, keys.google, options);
      return { text, extra };
    }
    case "deepl": {
      const { text, ...rest } = req;
      const parts = splitText(text, 30000);
      return { text: (await deeplTranslate({ ...rest, texts: parts }, keys.deepl, options)).texts.join("") };
    }
    case "gemini": {
      const prompt = { system: translationInstructions(req), input: req.text };
      const config = { key: keys.gemini, model: settings.geminiModel };
      return { text: tidy(await geminiGenerate(prompt, config, options), req.text) };
    }
    case "cohere": {
      const prompt = { system: "", input: translationMessage(req) };
      const config = { key: keys.cohere, model: settings.cohereModel };
      return { text: tidy(await cohereGenerate(prompt, config, options), req.text) };
    }
  }
}

/** LLMs sometimes add or drop the whitespace around a text; keep what the source had. */
function tidy(output: string, source: string): string {
  const [lead] = source.match(/^\s*/) ?? [""];
  const [trail] = source.match(/\s*$/) ?? [""];
  return `${lead}${output.trim()}${trail}`;
}

export const canAssist = () => turnedOn("gemini") || turnedOn("cohere");

/** Runs a language-model task (options, rewrites, explanations) on Gemini, or on Cohere when Gemini is missing or fails. */
export async function assist(prompt: Prompt, options: RunOptions = {}): Promise<string> {
  const gemini = turnedOn("gemini");
  const cohere = turnedOn("cohere");
  const onCohere = () => cohereGenerate(prompt, { key: settings.keys.cohere, model: COHERE_ASSISTANT_MODEL }, options);
  if (!gemini) {
    if (cohere && !prompt.media) return onCohere();
    throw new EngineError(`This needs ${prompt.media ? "Gemini" : "Gemini or Cohere"}. Set it up in settings.`, "key");
  }
  try {
    return await geminiGenerate(prompt, { key: settings.keys.gemini, model: settings.geminiModel }, options);
  } catch (e) {
    if (isAbort(e) || !cohere || prompt.media) throw e;
    return onCohere();
  }
}

/** One text into several languages with a single request, for the free plan of Gemini. */
export async function geminiInto(
  targets: string[],
  req: Omit<TranslateRequest, "to">,
  options: RunOptions = {},
): Promise<Record<string, string>> {
  const system = [
    translationInstructions({ ...req, to: targets[0] }, targets.map(languageName).join(" and into ")).replace(
      /\nReply with[^\n]*$/,
      "",
    ),
    "Give each translation under the code of its language.",
  ].join("\n");
  const schema = {
    type: "object",
    properties: Object.fromEntries(targets.map((t) => [t, { type: "string", description: languageName(t) }])),
    required: targets,
  };
  const config = { key: settings.keys.gemini, model: settings.geminiModel };
  return JSON.parse(await geminiGenerate({ system, input: req.text, schema }, config, options));
}

/** Whether an engine keeps `<r1>` tags around the words they belong to. */
export const keepsTags = (id: EngineId) => id !== "google";

type Shared = Omit<TranslateRequest, "text"> & { from: string };

/** Many texts, in order: the parts of a document. */
export async function translateMany(
  id: EngineId,
  texts: string[],
  shared: Shared,
  options: RunOptions = {},
): Promise<string[]> {
  switch (id) {
    case "device":
      return (await deviceTranslate(texts, shared.from, shared.to))!;
    case "google":
      return googleMany(texts, shared.from, shared.to, settings.keys.google, options);
    case "deepl":
      return (
        await deeplTranslate(
          { ...shared, texts, tags: texts.some((t) => t.includes("<r")) },
          settings.keys.deepl,
          options,
        )
      ).texts;
    default: {
      const run = id === "gemini" ? geminiGenerate : cohereGenerate;
      const config =
        id === "gemini"
          ? { key: settings.keys.gemini, model: settings.geminiModel }
          : { key: settings.keys.cohere, model: COHERE_ASSISTANT_MODEL };
      const system = [
        translationInstructions({ ...shared, text: texts.join("\n") }).replace(/\nReply with[^\n]*$/, ""),
        "The message is a JSON array of texts from one document. Translate each one and keep their order and number.",
        "Tags like <r1>…</r1> mark formatting: keep each around the words that correspond to it.",
      ].join("\n");
      const schema = {
        type: "object",
        properties: { texts: { type: "array", items: { type: "string" } } },
        required: ["texts"],
      };
      const answer = JSON.parse(await run({ system, input: JSON.stringify(texts), schema }, config, options)) as {
        texts: string[];
      };
      if (answer.texts?.length !== texts.length)
        throw new EngineError(`${ENGINE_NAMES[id]} lost part of the document.`);
      return answer.texts;
    }
  }
}
