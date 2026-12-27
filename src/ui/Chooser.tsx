import { createEffect, createMemo, createSignal, For, on, onMount, Show } from "solid-js";
import { languageName, ownName, sameLanguage, searchLanguages } from "../lib/languages";
import { setSettings, settings } from "../lib/settings";
import { chooseSource, chooseTarget, from, fromChoice } from "../lib/translator";
import { searchActions, type Item } from "./actions";
import { chooser, editor, setChooser, view } from "./state";

/** Type on the left, choose on the right: actions, or a language. */
export function Chooser() {
  let input!: HTMLInputElement;
  let list!: HTMLUListElement;
  const [query, setQuery] = createSignal("");
  const [index, setIndex] = createSignal(0);

  const languages = (): Item[] => {
    const kind = chooser();
    const all = query().trim()
      ? searchLanguages(query())
      : [...settings.languages, ...searchLanguages("").filter((l) => !settings.languages.includes(l))];
    const items = all
      .filter((code) => kind !== "to" || !sameLanguage(code, from()))
      .filter((code) => kind !== "add-language" || !settings.languages.includes(code))
      .map((code) => ({
        label: languageName(code),
        note: ownName(code) === languageName(code) ? undefined : ownName(code),
        run: () => {
          if (kind === "to") chooseTarget(code);
          else if (kind === "from") chooseSource(code);
          else setSettings("languages", (now) => [...now, code]);
        },
      }));
    if (kind === "from" && fromChoice() && !query().trim())
      items.unshift({ label: "Detect the language", note: undefined, run: () => chooseSource(undefined) });
    return items;
  };
  const items = createMemo<Item[]>(() =>
    (chooser() === "actions" ? searchActions(query()) : languages()).slice(0, 300),
  );
  createEffect(on(items, () => setIndex(0)));
  createEffect(() => list.children[index()]?.scrollIntoView({ block: "nearest" }));

  const run = (item: Item | undefined) => {
    if (!item) return;
    setChooser(undefined);
    if (view() === "translate") editor.focus();
    item.run();
  };

  onMount(() => input.focus());

  const label = () =>
    ({
      actions: "What do you want to do?",
      from: "Your text is in",
      to: "Translate into",
      "add-language": "Add a language",
    })[chooser()!];

  return (
    <div class="chooser columns" role="dialog" aria-modal="true" aria-label={label()}>
      <input
        ref={input}
        class="text"
        type="text"
        placeholder={label()}
        aria-label={label()}
        role="combobox"
        aria-expanded="true"
        aria-controls="choices"
        aria-activedescendant={`choice-${index()}`}
        autocomplete="off"
        spellcheck={false}
        onInput={(e) => setQuery(e.currentTarget.value)}
        onKeyDown={(e) => {
          if (e.isComposing) return;
          const count = items().length;
          const step = { ArrowDown: 1, ArrowUp: -1, PageDown: 10, PageUp: -10 }[e.key];
          if (step && count) {
            e.preventDefault();
            setIndex((i) =>
              Math.abs(step) === 1 ? (i + step + count) % count : Math.min(count - 1, Math.max(0, i + step)),
            );
          } else if (e.key === "Enter") {
            e.preventDefault();
            run(items()[index()]);
          } else if (e.key === "Tab") e.preventDefault();
        }}
      />
      <ul ref={list} id="choices" role="listbox" class="list">
        <For each={items()} fallback={<li class="note">Nothing found</li>}>
          {(item, i) => (
            <li
              id={`choice-${i()}`}
              role="option"
              aria-selected={index() === i()}
              onPointerMove={() => setIndex(i())}
              onClick={() => run(item)}
            >
              <span>
                {item.label}
                <Show when={item.note}>
                  <span class="note">{item.note}</span>
                </Show>
              </span>
              <Show when={item.key}>
                <kbd>{item.key}</kbd>
              </Show>
            </li>
          )}
        </For>
      </ul>
    </div>
  );
}
