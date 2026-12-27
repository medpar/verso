import { baseCode, googleCode, normalizeCode } from "../languages";
import { splitText } from "../text";
import { served, through } from "./door";
import { request } from "./http";
import { EngineError, type RunOptions } from "./types";

export type DictionaryEntry = { word: string; pos: string; back: string[] };

export type GoogleResult = {
  text: string;
  from?: string;
  /** Latin transcription of the translation, for other scripts. */
  reading?: string;
  /** Other ways to say the whole text. */
  alternatives: string[];
  dictionary: DictionaryEntry[];
  /** The input as Google corrected it, when it looks misspelled. */
  correction?: string;
};

type Raw = {
  src?: string;
  sentences?: { trans?: string; translit?: string }[];
  dict?: { pos: string; entry?: { word: string; reverse_translation?: string[]; previous_word?: string }[] }[];
  alternative_translations?: { alternative?: { word_postproc: string }[] }[];
  spell?: { spell_res?: string };
};

const FREE = "https://translate.googleapis.com/translate_a/single";
const CLOUD = "https://translation.googleapis.com/language/translate/v2";
const CHUNK = 4500;

// Without a key, Google limits each connection. When it says no, leave it alone for a while instead of insisting.
const REST = 30 * 60_000;
const REST_KEY = "verso.google-rests-until";
const restsUntil = () => Number(localStorage.getItem(REST_KEY) ?? 0);

/** Why Google cannot be used right now, or undefined. */
export function googleRests(): string | undefined {
  const until = restsUntil();
  if (until < Date.now()) return undefined;
  const time = new Date(until).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  return `Google is limiting this connection. Verso will try it again at ${time}.`;
}

/** With a key, here or on the server, Google does not pause anyone. */
const official = (key: string) => !!key || served("google");

export async function googleTranslate(
  text: string,
  from: string | undefined,
  to: string,
  key: string,
  options: RunOptions = {},
): Promise<GoogleResult> {
  return official(key) ? cloud([text], from, to, key, options).then(([r]) => r) : free(text, from, to, options);
}

/** Many short texts at once, in order. */
export async function googleMany(
  texts: string[],
  from: string | undefined,
  to: string,
  key: string,
  options: RunOptions = {},
): Promise<string[]> {
  if (official(key)) return (await cloud(texts, from, to, key, options)).map((r) => r.text);
  // One request with a text per line; when the lines do not come back one to one, ask for each.
  const oneLine = texts.map((t) => t.replace(/\s*\n\s*/g, " "));
  const lines = (await free(oneLine.join("\n"), from, to, options)).text.split("\n");
  if (lines.length === texts.length) return lines;
  const out: string[] = [];
  for (const t of oneLine) out.push((await free(t, from, to, options)).text);
  return out;
}

async function free(text: string, from: string | undefined, to: string, { signal }: RunOptions): Promise<GoogleResult> {
  const resting = googleRests();
  if (resting) throw new EngineError(resting, "limit");
  const parts = splitText(text, CHUNK);
  const raws: Raw[] = [];
  for (const part of parts) raws.push(await call(part, from, to, parts.length === 1, signal));
  const [first] = raws;
  const join = (key: "trans" | "translit") =>
    raws.map((r) => (r.sentences ?? []).map((s) => s[key] ?? "").join("")).join("");

  const translated = join("trans");
  if (!translated.trim()) throw new EngineError("Google returned no translation.");
  const segments = first.alternative_translations ?? [];
  return {
    text: translated,
    from: from ?? normalizeCode(first.src),
    reading: join("translit") || undefined,
    alternatives:
      segments.length === 1
        ? (segments[0].alternative ?? []).map((a) => a.word_postproc).filter((a) => a && a !== translated)
        : [],
    dictionary: (first.dict ?? []).flatMap(({ pos, entry }) =>
      (entry ?? []).map((e) => ({
        word: withArticle(e.word, e.previous_word, to),
        pos,
        back: e.reverse_translation ?? [],
      })),
    ),
    correction: first.spell?.spell_res || undefined,
  };
}

async function call(q: string, from: string | undefined, to: string, full: boolean, signal?: AbortSignal) {
  const params = new URLSearchParams({
    client: "gtx",
    sl: from ? googleCode(from) : "auto",
    tl: googleCode(to),
    hl: "en",
    dj: "1",
  });
  // Translation, language and reading; then dictionary, spelling and alternatives.
  for (const part of full ? ["t", "ld", "rm", "bd", "qca", "at"] : ["t", "ld", "rm"]) params.append("dt", part);
  try {
    // POST keeps the text out of the URL, so it works for long texts too.
    const response = await request("Google", `${FREE}?${params}`, {
      method: "POST",
      body: new URLSearchParams({ q }),
      signal,
      timeout: 6000,
    });
    return (await response.json()) as Raw;
  } catch (e) {
    // Its "are you a robot" page reaches a browser as a failed request.
    const refused = e instanceof EngineError && (e.kind === "network" || e.kind === "limit" || e.kind === "key");
    if (refused && navigator.onLine) {
      localStorage.setItem(REST_KEY, String(Date.now() + REST));
      throw new EngineError(googleRests()!, "limit");
    }
    throw e;
  }
}

async function cloud(
  q: string[],
  from: string | undefined,
  to: string,
  key: string,
  { signal }: RunOptions,
): Promise<GoogleResult[]> {
  const { url, headers } = through("google", key, CLOUD, { "X-goog-api-key": key });
  const response = await request("Google", url, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify({ q, target: googleCode(to), source: from && googleCode(from), format: "text" }),
    signal,
  });
  const json = (await response.json()) as {
    data?: { translations?: { translatedText: string; detectedSourceLanguage?: string }[] };
  };
  const found = json.data?.translations ?? [];
  if (found.length !== q.length) throw new EngineError("Google returned no translation.");
  return found.map((t) => ({
    text: t.translatedText,
    from: from ?? normalizeCode(t.detectedSourceLanguage),
    alternatives: [],
    dictionary: [],
  }));
}

/** Google's articles are right for Romance languages but often wrong for German ("der Bank"), so German gets none. */
function withArticle(word: string, article: string | undefined, to: string): string {
  if (!article || baseCode(to) === "de") return word;
  return article.endsWith("'") ? `${article}${word}` : `${article} ${word}`;
}
