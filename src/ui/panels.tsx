import { createEffect, createSignal, For, on, onCleanup, onMount, Show, type JSX } from "solid-js";
import {
  explain,
  otherWays,
  phraseOptions,
  REWRITES,
  rewrite,
  type Option,
  type Rewrite,
  type Turn,
} from "../lib/assist";
import { synonyms } from "../lib/dictionary";
import { canAssist, ENGINE_NAMES, isAbort, translateWith, usable, type EngineId } from "../lib/engines";
import { direction, languageName, bcp47 } from "../lib/languages";
import { settings } from "../lib/settings";
import { counterpart, sentences, words, type Range } from "../lib/text";
import { addVersion, from, load, result, setResult, shared, source, to, versions } from "../lib/translator";
import { editor, setPanel, setView } from "./state";
import type { Preview } from "./Output";

/** What can be chosen in the open panel. */
type Choice = { label: string; note?: string; key?: string; preview?: Preview; run: () => void };

const [choices, setChoices] = createSignal<Choice[]>([]);
const [index, setIndex] = createSignal(-1);

export function moveChoice(step: number): void {
  const count = choices().length;
  if (!count) return;
  // One place more than the choices: the text as it was.
  setIndex((i) => ((i + 1 + step + count + 1) % (count + 1)) - 1);
}

/** Takes the marked choice. False when none is marked. */
export function pickChoice(): boolean {
  const choice = choices()[index()];
  choice?.run();
  return !!choice;
}

type Look = (preview: Preview | undefined) => void;

/** The state a panel starts with, and the end of its requests when it closes. */
function useChoices(look?: Look): AbortSignal {
  const controller = new AbortController();
  setChoices([]);
  setIndex(-1);
  createEffect(on(index, (i) => look?.(choices()[i]?.preview), { defer: true }));
  onCleanup(() => controller.abort());
  return controller.signal;
}

function Choices(props: { lang?: string }) {
  return (
    <ul
      role="listbox"
      aria-label="Choices"
      lang={props.lang && bcp47(props.lang)}
      dir={props.lang ? direction(props.lang) : undefined}
    >
      <For each={choices()}>
        {(choice, i) => (
          <li
            role="option"
            aria-selected={index() === i()}
            ref={(el) => createEffect(() => index() === i() && el.scrollIntoView({ block: "nearest" }))}
            onClick={() => choice.run()}
          >
            {choice.label}
            <Show when={choice.note}>
              <span class="note" lang={bcp47(settings.notesLanguage)}>
                {choice.note}
              </span>
            </Show>
          </li>
        )}
      </For>
    </ul>
  );
}

/** One line to say something in your own words. */
function Wish(props: { placeholder: string; focus?: boolean; onSend: (text: string) => void }) {
  let input!: HTMLInputElement;
  onMount(() => props.focus && input.focus({ preventScroll: true }));
  return (
    <input
      ref={input}
      type="text"
      placeholder={props.placeholder}
      aria-label={props.placeholder}
      autocomplete="off"
      onKeyDown={(e) => {
        if (e.isComposing) return;
        if (e.key === "ArrowDown" || e.key === "ArrowUp") {
          if (!choices().length) return;
          e.preventDefault();
          moveChoice(e.key === "ArrowDown" ? 1 : -1);
        } else if (e.key === "Enter") {
          e.preventDefault();
          e.stopPropagation();
          const text = input.value.trim();
          if (text) {
            input.value = "";
            props.onSend(text);
          } else pickChoice();
        }
      }}
    />
  );
}

function Status(props: { busy: boolean; problem?: string; children?: JSX.Element }) {
  return (
    <>
      <Show when={props.busy}>
        <p class="thinking" role="status" aria-label="Working on it">
          <i />
        </p>
      </Show>
      <Show when={props.problem}>
        <p class="note" role="alert">
          {props.problem}
        </p>
      </Show>
      {props.children}
    </>
  );
}

const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e));
const pairNow = () => ({ source: source(), from: from(), to: to() });

// ---- Other ways to say a word or a phrase

export function OptionsPanel(props: { range: Range; preview: Look; pick: (text: string) => void }) {
  const signal = useChoices(props.preview);
  const [busy, setBusy] = createSignal(false);
  const [problem, setProblem] = createSignal<string>();
  // eslint-disable-next-line solid/reactivity -- a panel belongs to one range; another range mounts another panel
  const range = props.range;
  const now = result()!;
  const said = now.text.slice(range.start, range.end);
  const first = sentences(now.text, now.to);
  // The sentence, or sentences, around the chosen words.
  const inside = first.filter((s) => s.end > range.start && s.start < range.end);
  const sentence = { start: inside[0]?.start ?? 0, end: inside[inside.length - 1]?.end ?? now.text.length };
  const around = now.text.slice(sentence.start, sentence.end);
  const local = { start: range.start - sentence.start, end: range.end - sentence.start };

  const toChoice = ({ text, note, full }: Option): Choice | undefined => {
    const wording = text.trim();
    if (!wording) return undefined;
    const trail = /\s*$/.exec(around)![0];
    const changed =
      full && full.includes(wording)
        ? full.trim() + trail
        : around.slice(0, local.start) + wording + around.slice(local.end);
    const whole = now.text.slice(0, sentence.start) + changed + now.text.slice(sentence.end);
    // Where the new words are, looking near the old place first.
    const near = changed.indexOf(wording, Math.max(0, local.start - 12));
    const at = sentence.start + (near < 0 ? changed.indexOf(wording) : near);
    return {
      label: wording,
      note: note?.trim() || undefined,
      preview: { text: whole, pick: { start: at, end: at + wording.length } },
      run: () => props.pick(whole),
    };
  };

  const quick: Option[] = [];
  const add = (options: Option[], keep = true) => {
    const seen = new Set([said.toLowerCase()]);
    const all = [...(keep ? quick : []), ...options].filter((o) => {
      const key = o.text.trim().toLowerCase();
      return !seen.has(key) && seen.add(key);
    });
    setChoices(all.flatMap((o) => toChoice(o) ?? []));
  };

  // At once and for free: how the other engines put it, and the dictionary.
  for (const [engine, version] of Object.entries(versions())) {
    const wording = version.text !== now.text && counterpart(now.text, range, version.text);
    if (wording && wording.length < 80) quick.push({ text: wording, note: ENGINE_NAMES[engine as EngineId] });
  }
  if (words(now.source).length <= 2)
    for (const d of now.extra?.dictionary.slice(0, 6) ?? [])
      quick.push({ text: d.word, note: d.back.slice(0, 3).join(", ") });
  add([]);

  const ask = async (wish: string) => {
    setBusy(true);
    setProblem(undefined);
    try {
      await phraseOptions(pairNow(), around, local, wish, (o) => add(o, !wish), signal);
    } catch (e) {
      if (!isAbort(e)) setProblem(messageOf(e));
    } finally {
      setBusy(false);
    }
  };

  // Moving over words with the arrow keys should not send a request for each.
  const wait = setTimeout(async () => {
    if (canAssist()) return ask("");
    if (/\s/.test(said)) return;
    setBusy(true);
    const found = await synonyms(said, now.to);
    if (signal.aborted) return;
    setBusy(false);
    add(found.map((text) => ({ text })));
  }, 220);
  onCleanup(() => clearTimeout(wait));

  return (
    <div class="panel">
      <Choices lang={now.to} />
      <Status busy={busy()} problem={problem()}>
        <Show
          when={canAssist()}
          fallback={
            <Show when={!busy()}>
              <p class="note">
                {choices().length
                  ? "Add a Gemini key for more, in context. "
                  : "Add a Gemini key to see other ways to say this. "}
                <button onClick={() => setView("settings")}>Settings</button>
              </p>
            </Show>
          }
        >
          <Wish placeholder="Or say how to change it" onSend={(wish) => void ask(wish)} />
        </Show>
      </Status>
    </div>
  );
}

// ---- Rewriting a whole text

export function RewritePanel(props: { on: "result" | "source"; preview: Look; pick: (text: string) => void }) {
  const signal = useChoices(props.preview);
  const [busy, setBusy] = createSignal(false);
  const [problem, setProblem] = createSignal<string>();
  const own = () => props.on === "source";

  const work = async (task: () => Promise<unknown>) => {
    setBusy(true);
    setProblem(undefined);
    setIndex(-1);
    try {
      await task();
    } catch (e) {
      if (!isAbort(e)) setProblem(messageOf(e));
    } finally {
      setBusy(false);
    }
  };

  const change = (how: string) =>
    work(async () => {
      const text = own() ? source() : result()!.text;
      const language = own() ? from() : to();
      const next = await rewrite(text, language, how, own() ? undefined : source(), { signal });
      if (signal.aborted) return;
      if (!own()) return props.pick(next);
      setPanel(undefined);
      editor.set(next);
      load(next, language);
    });

  const more = () =>
    work(async () => {
      setChoices([]);
      const show = (options: Option[]) =>
        setChoices(
          options.map(({ text, note }) => ({ label: text, note, preview: { text }, run: () => props.pick(text) })),
        );
      await otherWays(pairNow(), result()!.text, show, signal);
    });

  const kinds = (Object.keys(REWRITES) as Rewrite[]).filter((kind) => own() || kind !== "fix");
  setChoices([
    ...(own() ? [] : [{ label: "Three other ways", run: () => void more() }]),
    ...kinds.map((kind) => ({ label: REWRITES[kind][0], run: () => void change(REWRITES[kind][1]) })),
  ]);

  return (
    <div class="panel">
      <Show when={own()}>
        <p class="note">Your text in {languageName(from())}</p>
      </Show>
      <Choices />
      <Status busy={busy()} problem={problem()}>
        <Wish focus placeholder="Or say how, such as “for a ten-year-old”" onSend={(how) => void change(how)} />
      </Status>
    </div>
  );
}

// ---- The same text by every engine

export function ComparePanel(props: { preview: Look }) {
  const signal = useChoices(props.preview);
  const engines = usable(from(), to());
  const [waiting, setWaiting] = createSignal<EngineId[]>(engines.filter((id) => !versions()[id]));
  const [problems, setProblems] = createSignal<string[]>([]);
  const about = { source: source(), from: from(), to: to() };

  createEffect(() => {
    const said = versions();
    setChoices(
      engines.flatMap((engine) => {
        const version = said[engine];
        if (!version) return [];
        const run = () => {
          setPanel(undefined);
          const now = result()!;
          setResult({ ...now, ...version, engine, before: now.text, state: "final", extra: undefined });
        };
        return [
          {
            label: version.text,
            note: `${ENGINE_NAMES[engine]} ${seconds(version.ms)}`,
            preview: { text: version.text },
            run,
          },
        ];
      }),
    );
  });

  for (const engine of waiting()) {
    const start = performance.now();
    translateWith(engine, { text: about.source, from: about.from, to: about.to, ...shared() }, { signal })
      .then(({ text }) => addVersion(engine, about, { text, ms: performance.now() - start }))
      .catch((e) => !isAbort(e) && setProblems((all) => [...all, messageOf(e)]))
      .finally(() => setWaiting((all) => all.filter((id) => id !== engine)));
  }

  return (
    <div class="panel wide">
      <Choices lang={to()} />
      <Status busy={!!waiting().length} problem={problems().join(" ") || undefined}>
        <Show when={engines.length < 2 && !waiting().length}>
          <p class="note">
            There is only one engine to compare. <button onClick={() => setView("settings")}>Add a key</button>
          </p>
        </Show>
      </Status>
    </div>
  );
}

export const seconds = (ms: number) =>
  ms < 1000 ? `${Math.max(1, Math.round(ms))} ms` : `${(ms / 1000).toFixed(1)} s`;

// ---- Questions about the translation

export function AskPanel() {
  const signal = useChoices();
  const [turns, setTurns] = createSignal<Turn[]>([]);
  const [busy, setBusy] = createSignal(false);
  const [problem, setProblem] = createSignal<string>();

  const ask = async (question: string) => {
    const before = turns();
    const show = (answer: string) => setTurns([...before, { question, answer }]);
    show("");
    setBusy(true);
    setProblem(undefined);
    try {
      show(await explain(pairNow(), result()!.text, question, before, { signal, onPartial: show }));
    } catch (e) {
      if (!isAbort(e)) setProblem(messageOf(e));
    } finally {
      setBusy(false);
    }
  };
  void ask("");

  return (
    <div class="panel wide talk" lang={bcp47(settings.notesLanguage)}>
      <For each={turns()}>
        {(turn) => (
          <>
            <Show when={turn.question}>
              <p class="note">{turn.question}</p>
            </Show>
            <Show when={turn.answer}>
              <p>{turn.answer}</p>
            </Show>
          </>
        )}
      </For>
      <Status busy={busy() && !turns()[turns().length - 1]?.answer} problem={problem()}>
        <Wish focus placeholder="Ask about this translation" onSend={(q) => void ask(q)} />
      </Status>
    </div>
  );
}

// ---- What the translation says, back in the language of the text

export function BackPanel() {
  const signal = useChoices();
  const [text, setText] = createSignal("");
  const [problem, setProblem] = createSignal<string>();
  const now = result()!;
  // Another engine than the one that translated it is the better judge.
  const able = usable(now.to, now.from, "live");
  const engine = able.find((id) => id !== now.engine) ?? able[0];

  onMount(async () => {
    if (!engine) return setProblem(`None of your engines translates back into ${languageName(now.from)}.`);
    try {
      const back = await translateWith(
        engine,
        { text: now.text, from: now.to, to: now.from, ...shared() },
        { signal, onPartial: setText },
      );
      setText(back.text);
    } catch (e) {
      if (!isAbort(e)) setProblem(messageOf(e));
    }
  });

  return (
    <div class="panel wide">
      <p lang={bcp47(now.from)} dir={direction(now.from)}>
        {text()}
      </p>
      <Status busy={!text() && !problem()} problem={problem()}>
        <Show when={text()}>
          <p class="note">Read back by {engine === "device" ? "this device" : ENGINE_NAMES[engine!]}</p>
        </Show>
      </Status>
    </div>
  );
}
