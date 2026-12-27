import { eld } from "eld/small";
import { baseCode, normalizeCode } from "../languages";

/** Everyday words that n-grams get wrong because they are so short. */
const COMMON: Record<string, string> = {
  en: "hello hi yes the and you is are was what how why when where who this that thanks thank please good morning night tomorrow today house butterfly water love work gift red once find found get make take home time day week with for from have has not but your my it he she we they in of to do does did can will would should could",
  es: "hola sí si no el la los las un una y qué que cómo como por para con gracias buenos días noches mañana hoy ayer casa mariposa fin rojo pan once agua trabajo factura es está son del al se lo le te me mi tu su pero muy más cuando donde quién echar",
  de: "hallo ja nein der die das und ist sind war was wie warum wann wo wer danke bitte guten morgen tag nacht heute gestern haus schmetterling wasser liebe arbeit gift rot rechnung ich du er sie wir ihr nicht kein ein eine mit für von zu auf im am den dem des aber oder auch noch schon mal",
  fr: "bonjour salut oui non le la les un une et est sont quoi comment pourquoi quand où qui merci s'il vous plaît bon jour nuit demain aujourd'hui hier maison papillon eau amour travail fin facture rouge pain je tu il elle nous ils ne pas mais avec pour de du des au aux ce cette dans sur",
  it: "ciao sì grazie buongiorno domani oggi ieri casa farfalla acqua amore lavoro come perché quando dove chi il lo gli di che è sono non ma con per una della",
  pt: "olá sim não obrigado obrigada bom dia noite amanhã hoje ontem borboleta água amor trabalho você como porque quando onde quem o os as um uma é são mas com para do da em pela ajuda",
  nl: "ik je jij het een van niet maar wat hoe waarom bedankt goedemorgen deze zijn heb is en de met voor",
};
const common = new Map<string, string[]>();
for (const [language, list] of Object.entries(COMMON))
  for (const word of list.split(" ")) common.set(word, [...(common.get(word) ?? []), language]);

/** Letters that only some of these languages use. */
const LETTERS: [RegExp, string][] = [
  [/[ñ¿¡]/i, "es"],
  [/ß/, "de"],
  [/[ãõ]/i, "pt"],
  [/[œùû]/i, "fr"],
  [/[ąęłśźż]/i, "pl"],
  [/[řěů]/i, "cs"],
  [/[ğış]/, "tr"],
  [/[іїєґ]/i, "uk"],
  [/[ыэ]/i, "ru"],
];

/**
 * The language of a text. Few words say little, so they are matched against the languages the person uses; longer texts
 * can be anything.
 */
export function detect(text: string, mine: string[]): string | undefined {
  const sample = text.slice(0, 1500);
  const list = sample.toLowerCase().match(/[\p{L}\p{M}'’]+/gu) ?? [];
  if (!list.length) return undefined;

  const scores = new Map<string, number>();
  for (const [code, score] of Object.entries(eld.detect(sample).getScores() as Record<string, number>)) {
    const normal = normalizeCode(code);
    if (normal) scores.set(normal, score);
  }
  for (const [letters, language] of LETTERS)
    if (letters.test(sample)) scores.set(language, (scores.get(language) ?? 0) + 0.3);
  if (!/\p{Script=Latin}/u.test(sample)) {
    // Close calls between Cyrillic languages go to the most spoken one.
    if (scores.has("ru")) scores.set("ru", scores.get("ru")! + 0.02);
    return best(scores);
  }

  const known = mine.map(baseCode);
  const reach = Math.min(list.length, 40);
  for (const word of list.slice(0, 40))
    for (const language of common.get(word.replace("’", "'")) ?? [])
      scores.set(language, (scores.get(language) ?? 0) + (known.includes(language) ? 0.8 : 0.35) / reach);
  // The person's own languages are likelier, less so the more text there is to judge by.
  const lean = list.length <= 2 ? 0.6 : list.length <= 4 ? 0.12 : 0.6 / list.length;
  for (const language of known) scores.set(language, (scores.get(language) ?? 0) + lean);

  const winner = best(scores);
  return mine.find((code) => baseCode(code) === winner) ?? winner;
}

function best(scores: Map<string, number>): string | undefined {
  let winner: string | undefined;
  let top = 0;
  for (const [code, score] of scores)
    if (score > top) {
      winner = code;
      top = score;
    }
  return winner;
}
