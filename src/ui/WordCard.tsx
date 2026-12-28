import { createEffect, createSignal, For, on, onCleanup, Show } from "solid-js";
import { wordCard } from "../lib/assist";
import { senses, type Sense } from "../lib/dictionary";
import { canAssist, online } from "../lib/engines";
import { bcp47 } from "../lib/languages";
import { settings } from "../lib/settings";
import { from, isWord, replaceResult, result, source, to } from "../lib/translator";

const cards = new Map<string, Sense[]>();

/** For a word or two: its meanings, each with an example. Appears by itself below the translation. */
export function WordCard() {
  const [list, setList] = createSignal<Sense[]>([]);
  let controller: AbortController | undefined;
  onCleanup(() => controller?.abort());

  createEffect(
    on([() => result()?.source, () => result()?.to, () => result()?.state === "final"], ([, , ready]) => {
      const about = { source: source(), from: from(), to: to() };
      const key = JSON.stringify([about, canAssist(), settings.notesLanguage]);
      if (!isWord()) return setList([]);
      const known = cards.get(key);
      if (known) return setList(known);
      if (!ready) return;
      controller?.abort();
      controller = new AbortController();
      const { signal } = controller;
      setList([]);
      const keep = (found: Sense[]) => {
        if (signal.aborted) return;
        if (found.length) cards.set(key, found);
        setList(found);
      };
      // Someone still typing the word does not need the entry of its first half.
      const wait = setTimeout(async () => {
        try {
          if (canAssist()) return keep(await wordCard(about, (s) => !signal.aborted && setList(s), signal));
        } catch {
          // The free dictionary is next.
        }
        const google = result()?.extra?.dictionary ?? [];
        if (google.length)
          return keep(
            google.slice(0, 6).map((d) => ({ pos: d.pos, word: d.word, note: d.back.slice(0, 4).join(", ") })),
          );
        if (online() && !/\s/.test(about.source.trim())) keep(await senses(about.source.trim(), about.from, about.to));
      }, 500);
      signal.addEventListener("abort", () => clearTimeout(wait));
    }),
  );

  return (
    <Show when={list().length}>
      <dl class="card">
        <h3>What it can mean</h3>
        <For each={list()}>
          {(s) => (
            <div class="row-of-two">
              <dt>
                <span class="why">{[s.pos, s.note].filter(Boolean).join(", ")}</span>
                <button lang={bcp47(to())} onClick={() => replaceResult(s.word!)}>
                  {s.word}
                </button>
              </dt>
              <Show when={s.example}>
                <dd>
                  <span lang={bcp47(from())}>{s.example}</span>
                  <Show when={s.exampleTranslation}>
                    <span lang={bcp47(to())}>{s.exampleTranslation}</span>
                  </Show>
                </dd>
              </Show>
            </div>
          )}
        </For>
      </dl>
    </Show>
  );
}
