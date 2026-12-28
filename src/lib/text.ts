export type Range = { start: number; end: number };

/** Splits on paragraph, then sentence, then word boundaries. Joining the pieces gives the text back. */
export function splitText(text: string, max: number): string[] {
  const parts: string[] = [];
  let rest = text;
  while (rest.length > max) {
    const window = rest.slice(0, max);
    const cut =
      [window.lastIndexOf("\n") + 1, Math.max(...[". ", "! ", "? ", "。"].map((s) => window.lastIndexOf(s))) + 1].find(
        (i) => i > max / 3,
      ) ||
      window.lastIndexOf(" ") + 1 ||
      max;
    parts.push(rest.slice(0, cut));
    rest = rest.slice(cut);
  }
  if (rest) parts.push(rest);
  return parts;
}

const segmenters = new Map<string, Intl.Segmenter>();
function segmenter(granularity: "word" | "sentence", language = "en"): Intl.Segmenter {
  const key = `${granularity}-${language}`;
  let found = segmenters.get(key);
  if (!found) {
    try {
      found = new Intl.Segmenter(language, { granularity });
    } catch {
      found = new Intl.Segmenter("en", { granularity });
    }
    segmenters.set(key, found);
  }
  return found;
}

/** "Sr. García" and "z. B. morgen" are not two sentences. */
const ABBREVIATION =
  /(?:^|[\s(])(?:\p{L}|Sra?|Srta|Dra?|Mrs?|Ms|Mme|Mlle|St|Nr|Prof|Hr|Fr|Ud|Uds|bzw|usw|ca|vs|etc|No|núm|pág|vol|approx|Inc|Ltd|Jr)\.\s*$/u;

/** Sentences as ranges that cover the whole text. A line break always ends one. */
export function sentences(text: string, language?: string): Range[] {
  const out: Range[] = [];
  let open: Range | undefined;
  for (const { index, segment } of segmenter("sentence", language).segment(text)) {
    if (open && !segment.trim()) {
      open.end = index + segment.length;
      continue;
    }
    if (
      open &&
      !text.slice(open.start, open.end).includes("\n") &&
      ABBREVIATION.test(text.slice(open.start, open.end))
    ) {
      open.end = index + segment.length;
      continue;
    }
    open = { start: index, end: index + segment.length };
    out.push(open);
  }
  return out;
}

export type Word = Range & { text: string };

/** The words of a text, without spaces and punctuation. */
export function words(text: string, language?: string): Word[] {
  const out: Word[] = [];
  for (const { index, segment, isWordLike } of segmenter("word", language).segment(text))
    if (isWordLike) out.push({ text: segment, start: index, end: index + segment.length });
  // "I'll" and "l'homme" read as one unit; Intl already keeps the first, but typographic hyphens split.
  return out;
}

export const wordCount = (text: string) => words(text).length;

/** The word at a position, also when the position is right after it. */
export const wordAt = (list: Word[], offset: number) => list.find((w) => offset >= w.start && offset <= w.end);

/** Grows a range to whole words and drops spaces at its edges. */
export function snap(list: Word[], range: Range): Range | undefined {
  const inside = list.filter((w) => w.end > range.start && w.start < range.end);
  if (!inside.length) return undefined;
  return { start: inside[0].start, end: inside[inside.length - 1].end };
}

/**
 * Pairs of ranges that differ between two texts, word by word. Compares at most about a thousand words around the
 * change, so it stays instant for long texts.
 */
export function differences(before: string, after: string): { before: Range; after: Range }[] {
  if (before === after) return [];
  const a = words(before);
  const b = words(after);
  const same = (i: number, j: number) => a[i].text === b[j].text;
  let head = 0;
  while (head < a.length && head < b.length && same(head, head)) head++;
  let tail = 0;
  while (tail < a.length - head && tail < b.length - head && same(a.length - 1 - tail, b.length - 1 - tail)) tail++;
  const n = a.length - head - tail;
  const m = b.length - head - tail;
  const rangeOf = (list: Word[], text: string, from: number, to: number): Range =>
    from < to
      ? { start: list[from].start, end: list[to - 1].end }
      : { start: list[from]?.start ?? text.length, end: list[from]?.start ?? text.length };
  if (!n && !m) return [];
  if (n * m > 1_000_000)
    return [{ before: rangeOf(a, before, head, head + n), after: rangeOf(b, after, head, head + m) }];

  // Longest common subsequence over the middle part.
  const width = m + 1;
  const table = new Uint16Array((n + 1) * width);
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--)
      table[i * width + j] = same(head + i, head + j)
        ? table[(i + 1) * width + j + 1] + 1
        : Math.max(table[(i + 1) * width + j], table[i * width + j + 1]);

  const out: { before: Range; after: Range }[] = [];
  let i = 0;
  let j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && same(head + i, head + j)) {
      i++;
      j++;
      continue;
    }
    const [i0, j0] = [i, j];
    while ((i < n || j < m) && !(i < n && j < m && same(head + i, head + j))) {
      if (j >= m || (i < n && table[(i + 1) * width + j] >= table[i * width + j + 1])) i++;
      else j++;
    }
    out.push({ before: rangeOf(a, before, head + i0, head + i), after: rangeOf(b, after, head + j0, head + j) });
  }
  return out;
}

/** A text in pieces, each with the same words as `before` or with new ones. */
export function pieces(before: string, after: string): { text: string; fresh: boolean }[] {
  const out: { text: string; fresh: boolean }[] = [];
  let done = 0;
  const add = (end: number, fresh: boolean) => {
    if (end > done) out.push({ text: after.slice(done, end), fresh });
    done = Math.max(done, end);
  };
  for (const { after: at } of differences(before, after)) {
    add(at.start, false);
    add(at.end, true);
  }
  add(after.length, false);
  return out;
}

/** What `other` says in the place of `range`, a phrase of `text`. Undefined when it says the same or cannot be told. */
export function counterpart(text: string, range: Range, other: string): string | undefined {
  const touching = differences(text, other).filter((d) => d.before.end > range.start && d.before.start < range.end);
  if (!touching.length) return undefined;
  const first = touching[0];
  const last = touching[touching.length - 1];
  // Only when the difference is about the size of the phrase; otherwise the sentences were built differently.
  if (first.before.start < range.start - 12 || last.before.end > range.end + 12) return undefined;
  const said = text.slice(range.start, range.end);
  const found =
    said.slice(0, Math.max(0, first.before.start - range.start)) +
    other.slice(first.after.start, last.after.end) +
    text.slice(last.before.end, Math.max(range.end, last.before.end));
  return found.trim() && found.trim() !== said ? found.trim() : undefined;
}

/** Fills the parts an engine has not streamed yet with what the draft says there, sentence by sentence. */
export function overDraft(partial: string, draft: string, language?: string): string {
  const said = sentences(partial, language);
  const drafted = sentences(draft, language);
  const done = said.length - 1;
  if (done <= 0) return drafted.length > 1 || partial.length < draft.length * 0.9 ? draft : partial;
  if (done >= drafted.length) return partial;
  return partial.slice(0, said[done].start) + draft.slice(drafted[done].start);
}

export const isUrl = (text: string) =>
  /^\s*(https?:\/\/|www\.)\S+\.\S+\s*$/i.test(text) ||
  /^\s*[\w-]+(\.[\w-]+)*\.(com|org|net|es|de|fr|eu|io|dev|co|uk|it|info|news)(\/\S*)?\s*$/i.test(text);
