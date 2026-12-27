import { useEffect, useMemo, useRef, useState } from "react";
import type { Sense } from "../../../src/lib/dictionary";
import { served } from "../../../src/lib/engines/door";
import { pauseBefore } from "../../../src/lib/engines/limits";
import type { EngineId } from "../../../src/lib/engines/types";
import { wordPrompt, type Pair } from "../../../src/lib/prompts";
import { wordCount } from "../../../src/lib/text";
import { assistList, enginesFor, languageOf, targetFor, translate } from "./engines";
import { person, settings } from "./settings";

/** One wording and the engines that gave it. */
export type Row = { text: string; engines: { id: EngineId; ms: number }[] };
export type Said = Pair & { text: string };
type Found = {
  about?: Pair;
  rows: Row[];
  others: { to: string; text: string }[];
  senses: Sense[];
  problem?: string;
  busy: boolean;
};

const NOTHING: Found = { rows: [], others: [], senses: [], busy: false };
/** How long the typing has to stop. */
const PAUSE = 250;
const EXTRAS = 800;
/** Google is often the first by a blink and seldom the best, so it lets the others go first for this long. */
const GOOGLE_WAITS = 450;

const keyOf = (...parts: string[]) => JSON.stringify(parts);
const sleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((done) => {
    const timer = setTimeout(done, ms);
    signal.addEventListener("abort", () => clearTimeout(timer), { once: true });
  });

type Wanted = {
  source: string;
  /** The language the person chose, or none to go by the language of the text. */
  target?: string;
  /** Also the engines with few free requests. */
  everyone: boolean;
  /** Connected to Verso. */
  ready: boolean;
  /** The text is being typed, so wait for a pause. */
  typing: boolean;
};

/** Asks all engines at once and lists each different wording in the order they come, so the first one stays put. */
export function useTranslations({ source, target, everyone, ready, typing }: Wanted) {
  const from = useMemo(() => languageOf(source), [source]);
  const to = targetFor(from, target);
  const [found, setFound] = useState<Found>(NOTHING);
  /** What the engines said in this session: going back to a text is instant. */
  const said = useRef(new Map<string, { text: string; ms: number }>());
  const senses = useRef(new Map<string, Sense[]>());
  /** The first translation of this text, for whoever does not wait to see it. */
  const coming = useMemo(() => Promise.withResolvers<Said | undefined>(), [source, from, to]);
  const page = useRef({ found, source, to, coming });
  page.current = { found, source, to, coming };

  useEffect(() => {
    if (!source.trim()) return setFound(NOTHING);
    const about: Pair = { source, from, to };
    if (!ready) return;

    const abort = new AbortController();
    const { signal } = abort;
    // What is on the page stays until there is something about this text to show instead.
    const put = (change: (now: Found) => Partial<Found>) => {
      if (signal.aborted) return;
      setFound((old) => {
        const now = keyOf(...Object.values(old.about ?? {})) === keyOf(source, from, to) ? old : { ...NOTHING, about };
        return { ...now, busy: old.busy, ...change(now) };
      });
    };
    const add = (id: EngineId, text: string, ms: number) => {
      coming.resolve({ ...about, text });
      put(({ rows }) => {
        if (rows.some((row) => row.engines.some((e) => e.id === id))) return {};
        const equal = rows.find((row) => row.text === text);
        if (!equal) return { rows: [...rows, { text, engines: [{ id, ms }] }], problem: undefined };
        return { rows: rows.map((r) => (r === equal ? { ...r, engines: [...r.engines, { id, ms }] } : r)) };
      });
    };

    const ids = enginesFor(from, to, everyone ? [...settings.live, "cohere"] : settings.live);
    const ask = async (id: EngineId) => {
      const key = keyOf(id, source, from, to);
      const known = said.current.get(key);
      if (known) return add(id, known.text, known.ms);
      if (typing) await sleep(id === "gemini" ? Math.max(PAUSE, pauseBefore(id)) : PAUSE, signal);
      const start = performance.now();
      const text = await translate(id, about, { signal });
      const ms = performance.now() - start;
      said.current.set(key, { text, ms });
      if (id === "google" && ids.length > 1)
        await Promise.race([coming.promise, sleep(Math.max(0, GOOGLE_WAITS - ms), signal)]);
      add(id, text, ms);
    };

    const extras = async () => {
      await sleep(typing ? EXTRAS : 0, signal);
      const rest =
        settings.others && source.length < 1500 ? settings.languages.filter((l) => l !== from && l !== to) : [];
      const others = rest.map(async (language) => {
        const [id] = enginesFor(
          from,
          language,
          settings.live.filter((e) => e !== "gemini"),
        );
        if (!id) return;
        const key = keyOf(id, source, from, language);
        const text = said.current.get(key)?.text ?? (await translate(id, { source, from, to: language }, { signal }));
        said.current.set(key, { text, ms: 0 });
        put((now) => ({
          others: rest.flatMap((l) => (l === language ? [{ to: l, text }] : now.others.filter((o) => o.to === l))),
        }));
      });
      const key = keyOf(source.trim(), from, to);
      const known = senses.current.get(key);
      const meanings = async () => {
        if (known) return put(() => ({ senses: known }));
        await assistList<Sense>(
          wordPrompt(about, person),
          (list) => {
            senses.current.set(key, list);
            put(() => ({ senses: list }));
          },
          signal,
        );
      };
      const isWord = source.trim().length < 40 && wordCount(source) <= 2 && served("gemini");
      // They are an extra: what goes wrong here is not worth a message.
      await Promise.allSettled([...others, isWord ? meanings() : undefined]);
    };

    setFound((old) => ({ ...old, busy: true }));
    void Promise.allSettled(ids.map(ask)).then((answers) => {
      const failed = answers.find((a) => a.status === "rejected");
      const none = answers.every((a) => a.status === "rejected");
      coming.resolve(undefined);
      put(() => ({
        busy: false,
        problem: !ids.length
          ? "None of your engines translates this"
          : none
            ? String((failed?.reason as Error | undefined)?.message)
            : undefined,
      }));
    });
    void extras();
    return () => abort.abort();
  }, [source, from, to, everyone, ready, typing]);

  /**
   * The translation of what is written now, also when the page still shows the one before: Enter can come right after
   * the last key. `written` is the text in the search bar, which gets here before the page knows about it.
   */
  const current = async (row: Row, written: () => string): Promise<Said | undefined> => {
    while (page.current.source !== written()) await new Promise((next) => setTimeout(next, 5));
    const { found, source, to, coming } = page.current;
    const { about } = found;
    return about?.source === source && about.to === to ? { ...about, text: row.text } : coming.promise;
  };
  return { ...found, from, to, current };
}
