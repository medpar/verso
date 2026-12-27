import { createEffect, createMemo, createResource, createSignal, For, on, onCleanup, onMount, Show } from "solid-js";
import { deleteEntry, listEntries, putEntry, revision, searchEntries, toCsv, type Entry } from "../lib/db";
import { bcp47, languageName } from "../lib/languages";
import { load, uncross } from "../lib/translator";
import { home } from "./actions";
import { editor, say } from "./state";

const PAGE = 60;

/** Everything translated so far, on the same two columns. */
export function History() {
  let input!: HTMLInputElement;
  let rows!: HTMLOListElement;
  const [entries] = createResource(revision, listEntries);
  const [query, setQuery] = createSignal("");
  const [onlySaved, setOnlySaved] = createSignal(false);
  const [index, setIndex] = createSignal(0);
  const [limit, setLimit] = createSignal(PAGE);
  const found = createMemo(() => searchEntries(entries.latest ?? [], query()).filter((e) => e.saved || !onlySaved()));
  const visible = () => found().slice(0, limit());

  createEffect(
    on([query, onlySaved], () => {
      setIndex(0);
      setLimit(PAGE);
    }),
  );
  createEffect(() => rows.children[index()]?.scrollIntoView({ block: "nearest" }));

  const open = (entry: Entry | undefined) => {
    if (!entry) return;
    home();
    queueMicrotask(() => {
      editor.set(entry.source);
      uncross();
      load(entry.source, entry.from, entry.to);
    });
  };
  const save = (entry: Entry | undefined) => entry && void putEntry({ ...entry, saved: !entry.saved });
  const remove = (entry: Entry | undefined) => {
    if (!entry) return;
    void deleteEntry(entry.id);
    setIndex((i) => Math.max(0, Math.min(i, found().length - 2)));
    say("Deleted");
  };

  const onKeyDown = (e: KeyboardEvent) => {
    const now = found()[index()];
    const command = e.metaKey || e.ctrlKey;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      const next = index() + (e.key === "ArrowDown" ? 1 : -1);
      if (next >= limit()) setLimit((n) => n + PAGE);
      setIndex(Math.max(0, Math.min(found().length - 1, next)));
    } else if (e.key === "Enter") open(now);
    else if (command && e.key === "s") save(now);
    else if (command && e.key === "Backspace") remove(now);
    else return;
    e.preventDefault();
  };

  // More rows when the end comes into view.
  let end!: HTMLDivElement;
  onMount(() => {
    input.focus();
    const seen = new IntersectionObserver(
      ([e]) => e.isIntersecting && limit() < found().length && setLimit((n) => n + PAGE),
      {
        rootMargin: "600px",
      },
    );
    seen.observe(end);
    onCleanup(() => seen.disconnect());
  });

  return (
    <section class="history" onKeyDown={onKeyDown} aria-label="History">
      <div class="columns tools">
        <input
          ref={input}
          type="text"
          class="text"
          placeholder="Search your translations"
          aria-label="Search your translations"
          autocomplete="off"
          onInput={(e) => setQuery(e.currentTarget.value)}
        />
        <div class="words">
          <button aria-pressed={!onlySaved()} onClick={() => setOnlySaved(false)}>
            All
          </button>
          <button aria-pressed={onlySaved()} onClick={() => setOnlySaved(true)}>
            Saved
          </button>
          <Show when={found().length}>
            <button class="end" onClick={() => download("verso.csv", toCsv(found()), "text/csv")}>
              Export
            </button>
          </Show>
        </div>
      </div>
      <ol ref={rows} role="listbox" aria-label="Translations">
        <For each={visible()}>
          {(e, i) => (
            <li
              role="option"
              aria-selected={index() === i()}
              class="columns"
              onClick={() => open(e)}
              onPointerMove={() => setIndex(i())}
            >
              <p lang={bcp47(e.from)}>{e.source}</p>
              <p lang={bcp47(e.to)}>{e.text}</p>
              <span class="row-tools">
                <span class="note">
                  {languageName(e.from)} to {languageName(e.to)}, {ago(e.at)}
                </span>
                <span class="words">
                  <button
                    tabindex={-1}
                    aria-pressed={e.saved}
                    onClick={(event) => {
                      event.stopPropagation();
                      save(e);
                    }}
                  >
                    {e.saved ? "Saved" : "Save"}
                  </button>
                  <button
                    tabindex={-1}
                    onClick={(event) => {
                      event.stopPropagation();
                      remove(e);
                    }}
                  >
                    Delete
                  </button>
                </span>
              </span>
            </li>
          )}
        </For>
      </ol>
      <div ref={end} />
      <Show when={entries.latest && !found().length}>
        <p class="note">
          {query()
            ? "Nothing matches."
            : onlySaved()
              ? "Press Save on a translation to keep it here."
              : "Translations you make appear here. They stay in this browser."}
        </p>
      </Show>
    </section>
  );
}

function ago(at: number): string {
  const days = Math.floor((new Date().setHours(0, 0, 0, 0) - new Date(at).setHours(0, 0, 0, 0)) / 86_400_000);
  const time = new Date(at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  if (days <= 0) return time;
  if (days === 1) return `yesterday ${time}`;
  return new Date(at).toLocaleDateString([], {
    day: "numeric",
    month: "short",
    year: days > 300 ? "numeric" : undefined,
  });
}

export function download(name: string, content: BlobPart, type = "application/octet-stream"): void {
  const url = URL.createObjectURL(content instanceof Blob ? content : new Blob([content], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
