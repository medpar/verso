import names from "./languages.json";

/** Every language Google Translate supports (code -> English name), plus regional variants for DeepL and the LLMs. */
export const LANGUAGES: Record<string, string> = names;

/** Codes other services use for a language Google names differently. */
const ALIASES: Record<string, string> = {
  he: "iw",
  jv: "jw",
  nb: "no",
  nn: "no",
  fil: "tl",
  zh: "zh-CN",
  "zh-hans": "zh-CN",
  "zh-hant": "zh-TW",
  "pt-br": "pt",
};

/** Any service's code ("EN", "pt-BR", "he") -> the code used in the app, or undefined. */
export function normalizeCode(code: string | undefined): string | undefined {
  if (!code) return undefined;
  const lower = code.toLowerCase();
  if (ALIASES[lower]) return ALIASES[lower];
  const exact = Object.keys(LANGUAGES).find((c) => c.toLowerCase() === lower);
  if (exact) return exact;
  const base = lower.split("-")[0];
  return ALIASES[base] ?? (LANGUAGES[base] ? base : undefined);
}

/** "en-GB" -> "en". */
export const baseCode = (code: string) => code.split("-")[0];

export const sameLanguage = (a: string, b: string) => baseCode(a) === baseCode(b);

export const languageName = (code: string) => LANGUAGES[code] ?? code;

/** Name without the region: "Portuguese (Brazil)" -> "Portuguese". */
export const shortName = (code: string) => languageName(code).replace(/ \(.*\)$/, "");

/** The code browsers and voices understand. */
export const bcp47 = (code: string) => ({ iw: "he", jw: "jv", no: "nb", tl: "fil", pt: "pt-BR" })[code] ?? code;

/** Code Google Translate understands: it has no regional English, Spanish or German. */
export const googleCode = (code: string) => (/^(en|es|de)-/.test(code) ? baseCode(code) : code);

const RTL = new Set(["ar", "iw", "fa", "ur", "ps", "sd", "ug", "yi", "dv", "ckb"]);
export const direction = (code: string) => (RTL.has(baseCode(code)) ? "rtl" : "ltr");

/** Languages whose name, own name or code starts with what was typed; the best matches first. */
export function searchLanguages(query: string): string[] {
  const wanted = plain(query);
  if (!wanted) return Object.keys(LANGUAGES);
  const score = (code: string) => {
    if (code.toLowerCase() === wanted) return 0;
    const name = plain(LANGUAGES[code]);
    if (name.startsWith(wanted)) return 1;
    if (plain(ownName(code)).startsWith(wanted)) return 2;
    return name.includes(` ${wanted}`) || name.includes(`(${wanted}`) ? 3 : 9;
  };
  return Object.keys(LANGUAGES)
    .map((code) => ({ code, rank: score(code) }))
    .filter(({ rank }) => rank < 9)
    .sort((a, b) => a.rank - b.rank)
    .map(({ code }) => code);
}

const plain = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();

const own = new Map<string, string>();
/** What its speakers call it: "de" -> "Deutsch". */
export function ownName(code: string): string {
  let name = own.get(code);
  if (name === undefined) {
    try {
      name = new Intl.DisplayNames([bcp47(code)], { type: "language" }).of(bcp47(code)) ?? "";
    } catch {
      name = "";
    }
    own.set(code, name);
  }
  return name;
}
