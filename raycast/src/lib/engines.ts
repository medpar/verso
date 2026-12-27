import { detect } from "../../../src/lib/device/detect";
import {
  COHERE_ASSISTANT_MODEL,
  COHERE_MODELS,
  cohereGenerate,
  cohereLanguages,
} from "../../../src/lib/engines/cohere";
import { deeplSupports, deeplTranslate } from "../../../src/lib/engines/deepl";
import { served } from "../../../src/lib/engines/door";
import { geminiGenerate, type Prompt } from "../../../src/lib/engines/gemini";
import { googleTranslate } from "../../../src/lib/engines/google";
import { translationInstructions, translationMessage } from "../../../src/lib/engines/prompt";
import { firstAnswer } from "../../../src/lib/engines/race";
import { EngineError, isAbort, type EngineId, type RunOptions } from "../../../src/lib/engines/types";
import { baseCode, sameLanguage } from "../../../src/lib/languages";
import { objectsIn, picturePrompt, type Pair } from "../../../src/lib/prompts";
import { splitText } from "../../../src/lib/text";
import { person, settings } from "./settings";

export const NAMES: Record<EngineId, string> = {
  deepl: "DeepL",
  gemini: "Gemini",
  google: "Google",
  cohere: "Cohere",
  device: "",
};

/** One or two letters say nothing about the language. */
export const languageOf = (text: string) =>
  (text.trim().length > 2 || /[^\p{Script=Latin}\P{L}]/u.test(text) ? detect(text, settings.languages) : undefined) ??
  settings.languages[0];

/** Into the language that was asked for, or the first of the person's languages that is another one. */
export const targetFor = (from: string, wanted?: string) =>
  wanted && !sameLanguage(wanted, from) ? wanted : settings.languages.find((code) => !sameLanguage(code, from))!;

function can(id: EngineId, from: string, to: string): boolean {
  if (!served(id)) return false;
  if (id === "deepl") return deeplSupports(from) && deeplSupports(to);
  if (id === "cohere") return cohereLanguages(COHERE_MODELS[0].id).includes(baseCode(to));
  return true;
}

export const enginesFor = (from: string, to: string, ids = settings.live) => ids.filter((id) => can(id, from, to));

/** `wish` is how the person wants this one, for the engines that listen. */
export async function translate(
  id: EngineId,
  { source, from, to }: Pair,
  options: RunOptions,
  wish = "",
): Promise<string> {
  const request = {
    text: source,
    from,
    to,
    tone: person.tone,
    instructions: [person.instructions, wish].filter(Boolean).join("\n"),
    glossary: settings.glossary,
  };
  // The engines drop the space around a text, which matters when it replaces a selection.
  const tidy = (said: string) => `${/^\s*/.exec(source)![0]}${said.trim()}${/\s*$/.exec(source)![0]}`;
  if (id === "google") return tidy((await googleTranslate(source, from, to, "", options)).text);
  if (id === "deepl")
    return tidy((await deeplTranslate({ ...request, texts: splitText(source, 30_000) }, "", options)).texts.join(""));
  if (id === "cohere")
    return tidy(
      await cohereGenerate(
        { system: "", input: translationMessage(request) },
        { key: "", model: COHERE_MODELS[0].id },
        options,
      ),
    );
  return tidy(
    await geminiGenerate(
      { system: translationInstructions(request), input: source },
      { key: "", model: settings.geminiModel },
      options,
    ),
  );
}

/** The first answer of any engine, for the commands that show nothing. */
export async function translateNow(source: string): Promise<Pair & { text: string }> {
  const from = languageOf(source);
  const to = targetFor(from);
  const order = enginesFor(from, to);
  if (!order.length) throw new EngineError("None of your engines can translate this", "unsupported");
  const run = (id: EngineId, signal: AbortSignal) => translate(id, { source, from, to }, { signal });
  const { answer } = await firstAnswer(order, run, new AbortController().signal, { slow: 1500 });
  return { source, from, to, text: answer };
}

/** Rewriting, explaining and the like: Gemini, or Cohere when Gemini cannot. */
export async function assist(prompt: Prompt, options: RunOptions = {}): Promise<string> {
  const cohere = served("cohere") && !prompt.media;
  try {
    return await geminiGenerate(prompt, { key: "", model: settings.geminiModel }, options);
  } catch (e) {
    if (isAbort(e) || !cohere) throw e;
    return cohereGenerate(prompt, { key: "", model: COHERE_ASSISTANT_MODEL }, options);
  }
}

/** The items of a list as they arrive. */
export async function assistList<T>(prompt: Prompt, onItems: (items: T[]) => void, signal: AbortSignal): Promise<void> {
  onItems(objectsIn<T>(await assist(prompt, { signal, onPartial: (text) => onItems(objectsIn<T>(text)) })));
}

export type Block = { text: string; translation: string };

/** The text in a picture, a JPEG in base64. */
export async function readPicture(data: string): Promise<Block[]> {
  const [mine, second] = settings.languages;
  return objectsIn<Block>(await assist(picturePrompt(data, mine, second, person)));
}
