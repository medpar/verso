import { createEffect, createMemo, createSignal, For, Match, on, onCleanup, onMount, Show, Switch } from "solid-js";
import { bcp47, direction, languageName } from "../lib/languages";
import { settings } from "../lib/settings";
import { speaking } from "../lib/speech";
import { differences, sentences, snap, wordAt, words, type Range, type Word } from "../lib/text";
import {
  chooseTarget,
  downloading,
  from,
  notice,
  others,
  replaceResult,
  result,
  source,
  to,
  working,
} from "../lib/translator";
import { copy, crossOver } from "./actions";
import { placeholder, sentenceAt } from "./Editor";
import { domRange, domRanges, mark, pointAt } from "./highlight";
import {
  AskPanel,
  BackPanel,
  ComparePanel,
  OptionsPanel,
  RewritePanel,
  moveChoice,
  pickChoice,
  previews,
} from "./panels";
import { copies, panel, setPanel, typing } from "./state";
import { WordCard } from "./WordCard";

/** A version of the translation being looked at before choosing it. */
export type Preview = { text: string; pick?: Range };

export function Output() {
  let box!: HTMLDivElement;
  let slot!: HTMLDivElement;
  const head = document.createTextNode("");
  const tail = document.createTextNode("");
  const nodes = [head, tail];
  const [preview, setPreview] = createSignal<Preview>();
  const shown = () => preview()?.text ?? result()?.text ?? "";
  const list = createMemo(() => words(shown(), to()));

  const pickedIn = (version: Preview | undefined): Range | undefined => {
    const open = panel();
    return open?.kind === "options" ? (version?.pick ?? open.range) : undefined;
  };
  const picked = () => pickedIn(preview());

  /** An open list sits right below the line of the chosen words, with the rest of the text after it. */
  const place = (text: string, range: Range | undefined, all: Word[]) => {
    if (head.data !== text) head.data = text;
    if (tail.length) tail.data = "";
    if (!range) return;
    const cut = lineEnd(range.end, text, all);
    if (cut >= text.length) return;
    head.data = text.slice(0, cut);
    tail.data = text.slice(cut);
  };

  /** How far down the list starts with the longest of its wordings. */
  let lowest = 0;
  /** Puts the text on the page. The list stays where it is, so nothing moves under the pointer. */
  const lay = () => {
    slot.style.marginTop = "";
    place(shown(), picked(), list());
    if (lowest) slot.style.marginTop = `${Math.max(0, lowest - slot.offsetTop)}px`;
    paint();
  };
  const measure = () => {
    lowest = 0;
    const versions = previews();
    if (versions.length) {
      slot.style.marginTop = "";
      const plain = { text: result()?.text ?? "" };
      for (const version of [plain, ...versions]) {
        const range = pickedIn(version);
        place(version.text, range, range ? words(version.text, to()) : []);
        lowest = Math.max(lowest, slot.offsetTop);
      }
    }
    lay();
  };

  const bottomOf = (at: number) => domRange(nodes, { start: at, end: at + 1 }).getClientRects()[0]?.bottom ?? 0;

  /** The range without the spaces where a line ends, because a line under them would stick out. */
  const underlined = (range: Range): globalThis.Range[] => {
    const out: globalThis.Range[] = [];
    let start = range.start;
    for (const { index, 0: space } of shown().slice(range.start, range.end).matchAll(/\s+/g)) {
      const [end, next] = [range.start + index, range.start + index + space.length];
      if (end <= start || next >= range.end || Math.abs(bottomOf(end - 1) - bottomOf(next)) < 2) continue;
      out.push(...domRanges(nodes, { start, end }));
      start = next;
    }
    return [...out, ...domRanges(nodes, { start, end: range.end })];
  };

  /** Where the line that holds an offset ends. */
  const lineEnd = (offset: number, text: string, all: Word[]): number => {
    const bottom = bottomOf(Math.max(0, offset - 1));
    if (!bottom) return text.length;
    const lineBreak = text.indexOf("\n", offset);
    const limit = lineBreak < 0 ? text.length : lineBreak + 1;
    const next = all.find((w) => w.start >= offset && (w.start >= limit || bottomOf(w.start) > bottom + 2));
    return Math.min(next?.start ?? text.length, limit);
  };

  const paint = () => {
    const text = shown();
    const range = picked();
    mark("pick", range ? underlined(range) : []);
    const news = preview() ? differences(result()?.text ?? "", text).map((d) => d.after) : [];
    mark("new", news.filter((r) => r.end > r.start).flatMap(underlined));
    const at = sentenceAt();
    let dim: Range[] = [];
    if (range) dim = sentences(text, to()).filter((s) => s.end <= range.start || s.start >= range.end);
    else if (at && at.count > 1 && typing()) {
      const all = sentences(text, to());
      if (all.length === at.count) dim = all.filter((_, i) => i !== at.index);
    }
    mark(
      "dim-result",
      dim.flatMap((r) => domRanges(nodes, r)),
    );
    const now = speaking();
    mark("said", now?.what === "result" && now.word ? [domRange(nodes, now.word)] : []);
  };

  createEffect(on([shown, panel, preview], lay));
  createEffect(on(previews, measure, { defer: true }));
  createEffect(on([typing, sentenceAt, speaking], paint, { defer: true }));
  // A panel that closes takes its preview with it.
  createEffect(on(panel, () => setPreview(undefined)));

  // Words that changed when the better engine answered glow for a moment.
  let glow: ReturnType<typeof setTimeout>;
  createEffect(
    on(result, (now) => {
      clearTimeout(glow);
      box.classList.remove("changing");
      const changes = now?.before && now.state === "final" ? differences(now.before, now.text) : [];
      const ranges = changes.map((d) => d.after).filter((r) => r.end > r.start);
      mark("change", ranges.flatMap(underlined));
      if (!ranges.length) return;
      void box.offsetWidth;
      box.classList.add("changing");
      glow = setTimeout(() => mark("change", []), 1400);
    }),
  );

  createEffect(
    on(
      copies,
      () => {
        box.classList.remove("copied");
        void box.offsetWidth;
        box.classList.add("copied");
      },
      { defer: true },
    ),
  );

  onMount(() => {
    box.prepend(head);
    box.append(tail);
    const resized = new ResizeObserver(() => panel() && measure());
    resized.observe(box);
    onCleanup(() => resized.disconnect());
  });

  const offsetAt = (x: number, y: number): number | undefined => {
    const point = pointAt(x, y);
    if (!point || (point.node !== head && point.node !== tail)) return undefined;
    const offset = point.offset + (point.node === tail ? head.length : 0);
    const word = wordAt(list(), offset);
    if (!word) return undefined;
    // The nearest letter can be far from the pointer, for example past the end of a line.
    const hit = [...domRange(nodes, word).getClientRects()].some(
      (r) => x >= r.left - 6 && x <= r.right + 6 && y >= r.top - 4 && y <= r.bottom + 4,
    );
    return hit ? offset : undefined;
  };

  const choose = (range: Range | undefined) => {
    setPreview(undefined);
    setPanel(range && { kind: "options", range });
  };

  const onPointerUp = (e: PointerEvent) => {
    if (slot.contains(e.target as Node) || e.button) return;
    if (!source()) return void crossOver();
    if (!result()) return;
    const selection = getSelection();
    if (
      selection &&
      !selection.isCollapsed &&
      box.contains(selection.anchorNode) &&
      box.contains(selection.focusNode)
    ) {
      const range = selection.getRangeAt(0);
      const offset = (node: Node, at: number) => at + (node === tail ? head.length : 0);
      const found = snap(list(), {
        start: offset(range.startContainer, range.startOffset),
        end: offset(range.endContainer, range.endOffset),
      });
      // On touch screens the selection keeps its own handles and menu.
      if (e.pointerType === "mouse") selection.removeAllRanges();
      return choose(found);
    }
    const at = offsetAt(e.clientX, e.clientY);
    const word = at === undefined ? undefined : wordAt(list(), at);
    const open = picked();
    choose(
      word && !(open && open.start === word.start && open.end === word.end)
        ? { start: word.start, end: word.end }
        : undefined,
    );
  };

  let hovering = 0;
  const onPointerMove = (e: PointerEvent) => {
    if (e.pointerType !== "mouse" || hovering) return;
    hovering = requestAnimationFrame(() => {
      hovering = 0;
      const at = slot.contains(e.target as Node) || e.buttons ? undefined : offsetAt(e.clientX, e.clientY);
      const word = at === undefined ? undefined : wordAt(list(), at);
      mark("hover", word ? [domRange(nodes, word)] : []);
      box.classList.toggle("over-word", !!word);
    });
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.target instanceof HTMLInputElement || e.metaKey || e.ctrlKey || e.altKey || !result()) return;
    const all = list();
    const now = picked();
    const step = ({ ArrowRight: 1, ArrowLeft: -1 } as Record<string, number>)[e.key];
    if (step && all.length) {
      e.preventDefault();
      if (!now) return choose(step > 0 ? all[0] : all[all.length - 1]);
      const first = all.findIndex((w) => w.end > now.start);
      const last = all.findLastIndex((w) => w.start < now.end);
      if (e.shiftKey) {
        const end = all[Math.min(all.length - 1, Math.max(first, last + step))].end;
        return choose({ start: all[first].start, end });
      }
      const next = all[Math.min(all.length - 1, Math.max(0, step > 0 ? last + 1 : first - 1))];
      return choose({ start: next.start, end: next.end });
    }
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      if (!panel()) return;
      e.preventDefault();
      moveChoice(e.key === "ArrowDown" ? 1 : -1);
    } else if (e.key === "Enter" && !(e.target instanceof HTMLButtonElement)) {
      e.preventDefault();
      if (!pickChoice()) void copy();
    }
  };

  let returning = false;
  const pick = (text: string) => {
    setPanel(undefined);
    replaceResult(text);
    returning = true;
    box.focus({ preventScroll: true });
    returning = false;
  };

  return (
    <div class="pane">
      <div
        ref={box}
        class="text out"
        classList={{
          stale: working() && !!result() && result()!.source !== source(),
          empty: !shown(),
          trying: !!preview(),
        }}
        tabindex={result() ? 0 : -1}
        role="group"
        aria-label={result() ? `Translation in ${languageName(to())}. Arrow keys choose words.` : "Translation"}
        aria-live="polite"
        aria-busy={working()}
        lang={bcp47(to())}
        dir={shown() ? direction(to()) : undefined}
        data-placeholder={source() ? undefined : placeholder(to())}
        onPointerUp={onPointerUp}
        onPointerMove={onPointerMove}
        onPointerLeave={() => mark("hover", [])}
        onKeyDown={onKeyDown}
        onFocus={(e) => {
          // Someone who arrives with Tab starts at the first word; someone who has just chosen does not.
          if (!returning && e.currentTarget.matches(":focus-visible") && !panel() && list().length) choose(list()[0]);
        }}
        onCopy={(e) => {
          const range = picked();
          if (!range || !getSelection()?.isCollapsed || e.target instanceof HTMLInputElement) return;
          e.preventDefault();
          e.clipboardData?.setData("text/plain", shown().slice(range.start, range.end));
        }}
      >
        <div ref={slot} class="slot" classList={{ open: !!panel() }}>
          <Switch>
            <Match when={panel()?.kind === "options" && (panel() as { range: Range }).range} keyed>
              {(range) => <OptionsPanel range={range} preview={setPreview} pick={pick} />}
            </Match>
            <Match when={panel()?.kind === "rewrite" && (panel() as { on: "result" | "source" }).on} keyed>
              {(on) => <RewritePanel on={on} preview={setPreview} pick={pick} />}
            </Match>
            <Match when={panel()?.kind === "compare"}>
              <ComparePanel preview={setPreview} />
            </Match>
            <Match when={panel()?.kind === "ask"}>
              <AskPanel />
            </Match>
            <Match when={panel()?.kind === "back"}>
              <BackPanel />
            </Match>
          </Switch>
        </div>
      </div>

      <Show when={!result() && source().trim()}>
        <Show
          when={notice()}
          fallback={
            <Show when={downloading() !== undefined}>
              <p class="aside" role="status">
                Getting {languageName(from())} and {languageName(to())} ready on this device, {downloading()}%
              </p>
            </Show>
          }
        >
          {(n) => (
            <p class="aside" role="alert">
              {n().text}
              <Show when={n().action}>{(a) => <button onClick={() => a().run()}>{a().label}</button>}</Show>
            </p>
          )}
        </Show>
      </Show>

      <Show when={result() && !panel()}>
        <Show when={result()!.extra?.reading}>
          <p class="aside reading">{result()!.extra!.reading}</p>
        </Show>
        <WordCard />
      </Show>

      <Show when={settings.others && result() && others().length}>
        <div class="others">
          <For each={others()}>
            {(o) => (
              <button
                lang={bcp47(o.to)}
                dir={direction(o.to)}
                title={`Translate into ${languageName(o.to)}`}
                onClick={() => chooseTarget(o.to)}
              >
                {o.text}
              </button>
            )}
          </For>
        </div>
      </Show>
    </div>
  );
}
