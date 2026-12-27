import { baseCode } from "./languages";

/** Wiktionary through freedictionaryapi.com, which needs no key. Used for words when no language model is set up. */
export type Sense = { pos: string; word?: string; note?: string; example?: string; exampleTranslation?: string };

type Raw = {
  entries?: {
    partOfSpeech: string;
    synonyms: string[];
    senses: {
      definition: string;
      synonyms: string[];
      examples: string[];
      translations: { language: { code: string }; word: string }[];
    }[];
  }[];
};

const seen = new Map<string, Promise<Raw>>();
function entries(word: string, language: string): Promise<Raw> {
  const url = `https://freedictionaryapi.com/api/v1/entries/${baseCode(language)}/${encodeURIComponent(word)}?translations=true`;
  let found = seen.get(url);
  if (!found) {
    found = fetch(url, { referrerPolicy: "no-referrer", signal: AbortSignal.timeout(5000) })
      .then((r) => (r.ok ? r.json() : {}))
      .catch(() => ({}));
    seen.set(url, found);
  }
  return found;
}

/** Nouns in German keep their capital; elsewhere a capital only means the start of a sentence. */
async function look(word: string, language: string): Promise<Raw> {
  const lower = word.toLowerCase();
  const first = await entries(baseCode(language) === "de" ? word : lower, language);
  if (first.entries?.length || baseCode(language) !== "de") return first;
  return entries(lower === word ? word[0].toUpperCase() + word.slice(1) : lower, language);
}

/** What a word means: its translations, or its definition in English when the dictionary has none. */
export async function senses(word: string, from: string, to: string): Promise<Sense[]> {
  const raw = await look(word, from);
  const out: Sense[] = [];
  for (const { partOfSpeech, senses } of raw.entries ?? [])
    for (const { definition, translations, examples } of senses) {
      const found = [...new Set(translations.filter((t) => t.language.code === baseCode(to)).map((t) => t.word))];
      const note = definition.replace(/^(\([^)]*\)\s*)+/, "");
      if (found.length) out.push({ pos: partOfSpeech, word: found.slice(0, 3).join(", "), note });
      // For words of other languages, English definitions are the translation.
      else if (baseCode(to) === "en" && baseCode(from) !== "en")
        out.push({
          pos: partOfSpeech,
          word: note.replace(/ \(.*$/, ""),
          note: / \((.*)\)$/.exec(note)?.[1],
          example: examples[0],
        });
    }
  // "First-person singular present indicative of bancar" is grammar, not a meaning.
  const grammar = /\b(singular|plural|indicative|subjunctive|participle|imperative|inflection|form|tense) (form )?of\b/;
  return out.filter((s) => s.word && s.word.length < 60 && !grammar.test(s.word)).slice(0, 6);
}

export async function synonyms(word: string, language: string): Promise<string[]> {
  const raw = await look(word, language);
  const all = (raw.entries ?? []).flatMap((e) => [...e.synonyms, ...e.senses.flatMap((s) => s.synonyms)]);
  return [...new Set(all)].filter((w) => w !== word && !w.startsWith("Thesaurus:")).slice(0, 8);
}
