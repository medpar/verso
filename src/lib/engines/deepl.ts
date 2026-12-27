import { baseCode, normalizeCode } from "../languages";
import { through } from "./door";
import { request } from "./http";
import { termsIn } from "./prompt";
import { EngineError, type RunOptions, type TranslateRequest } from "./types";

/** Codes DeepL writes differently as a target. */
const TARGETS: Record<string, string> = {
  en: "EN-US",
  "es-ES": "ES",
  iw: "HE",
  jw: "JV",
  no: "NB",
  pt: "PT-BR",
  "zh-CN": "ZH-HANS",
  "zh-TW": "ZH-HANT",
};
const SOURCES: Record<string, string> = { iw: "HE", jw: "JV", no: "NB" };

const LANGUAGES = new Set(
  "ar bg cs da de el en es et fi fr iw hu id it ja ko lt lv nl no pl pt ro ru sk sl sv th tr uk vi zh".split(" "),
);
/** Targets where DeepL accepts free-form instructions. */
const INSTRUCTABLE = new Set(["de", "en", "es", "fr", "it", "ja", "ko", "zh"]);

export const DEEPL_DOCUMENTS = "docx pptx xlsx pdf html htm txt srt".split(" ");

export const deeplSupports = (code: string) => LANGUAGES.has(baseCode(code));
const target = (code: string) => TARGETS[code] ?? code.toUpperCase();
const source = (code: string) => SOURCES[baseCode(code)] ?? baseCode(code).toUpperCase();
const formality = (tone: TranslateRequest["tone"]) =>
  tone === "formal" ? "prefer_more" : tone === "informal" ? "prefer_less" : undefined;

/** Always through a server, because DeepL refuses calls from browsers. See api/deepl.ts. */
const api = (path: string, key: string) => {
  const { url, headers } = through("deepl", key, "/api/deepl?", { "x-deepl-key": key });
  return { url: `${url}${/[?]$/.test(url) ? "" : "&"}path=${encodeURIComponent(path)}`, headers };
};

export async function deeplTranslate(
  req: Omit<TranslateRequest, "text"> & { texts: string[]; tags?: boolean },
  key: string,
  { signal }: RunOptions = {},
): Promise<{ texts: string[]; from?: string }> {
  const { texts, from, to, tone, instructions, glossary, tags } = req;
  const rules = INSTRUCTABLE.has(baseCode(to))
    ? [
        ...termsIn(texts.join("\n"), glossary).map(([a, b]) => `Translate "${a}" as "${b}"`),
        ...(instructions ?? "").split("\n"),
      ]
        .map((line) => line.trim().slice(0, 300))
        .filter(Boolean)
        .slice(0, 10)
    : [];
  const { url, headers } = api("/v2/translate", key);
  const response = await request("DeepL", url, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify({
      text: texts,
      target_lang: target(to),
      source_lang: from ? source(from) : undefined,
      formality: formality(tone),
      custom_instructions: rules.length ? rules : undefined,
      ...(tags ? { tag_handling: "xml" } : {}),
    }),
    signal,
  });
  const json = (await response.json()) as { translations?: { text: string; detected_source_language?: string }[] };
  const found = json.translations ?? [];
  if (found.length !== texts.length) throw new EngineError("DeepL returned no translation.");
  return { texts: found.map((t) => t.text), from: from ?? normalizeCode(found[0].detected_source_language) };
}

export async function deeplUsage(key: string): Promise<{ used: number; limit: number }> {
  const { url, headers } = api("/v2/usage", key);
  const response = await request("DeepL", url, { headers });
  const json = (await response.json()) as { character_count: number; character_limit: number };
  return { used: json.character_count, limit: json.character_limit };
}

/** DeepL's own document translation, which keeps the layout. */
export async function deeplDocument(
  file: File,
  { from, to, tone }: Pick<TranslateRequest, "from" | "to" | "tone">,
  key: string,
  onProgress: (message: string) => void,
  signal?: AbortSignal,
): Promise<Blob> {
  const form = new FormData();
  form.append("target_lang", target(to));
  if (from) form.append("source_lang", source(from));
  const level = formality(tone);
  if (level) form.append("formality", level);
  form.append("file", file, file.name);

  const { url, headers } = api("/v2/document", key);
  onProgress("Sending it to DeepL");
  const upload = await request("DeepL", url, {
    method: "POST",
    headers,
    body: form,
    timeout: 120000,
    signal,
  });
  const { document_id, document_key } = (await upload.json()) as { document_id: string; document_key: string };
  const init = {
    method: "POST",
    headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify({ document_key }),
    signal,
  };

  for (;;) {
    await new Promise((done) => setTimeout(done, 1500));
    const status = (await (await request("DeepL", api(`/v2/document/${document_id}`, key).url, init)).json()) as {
      status: "queued" | "translating" | "done" | "error";
      error_message?: string;
    };
    if (status.status === "error") throw new EngineError(`DeepL: ${status.error_message ?? "could not translate it"}`);
    if (status.status === "done") break;
    onProgress("DeepL is translating it");
  }
  const result = await request("DeepL", api(`/v2/document/${document_id}/result`, key).url, {
    ...init,
    timeout: 120000,
  });
  return result.blob();
}
