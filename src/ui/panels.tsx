import {
  batch,
  createEffect,
  createMemo,
  createSignal,
  For,
  Index,
  on,
  onCleanup,
  onMount,
  Show,
  untrack,
  type JSX,
} from "solid-js";
import {
  explain,
  otherWays,
  phraseOptions,
  REASONS,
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
import { counterpart, pieces, sentences, words, type Range } from "../lib/text";
import { addVersion, from, load, result, setResult, shared, source, to, versions } from "../lib/translator";
import { editor, setPanel, setView } from "./state";
import type { Preview } from "./Output";

/** What can be chosen in the open panel. One without `run` is still on its way and keeps its place. */
type Choice = {
  /** Why someone would choose it. */
  label: string;
  /** A detail of the label, such as the time it took. */
  detail?: string;
  text?: string;
  /** Stands in for the text until it is there. */
  ghost?: string;
  /** The heading above it, for the choices that are not under the title of the panel. */
  group?: string;
  preview?: Preview;
  run?: () => void;
};

const [choices, setChoices] = createSignal<Choice[]>([]);
const [index, setIndex] = createSignal(-1);
/** Someone who points at a choice sees it already; with the keys it may be off the page. */
let byKey = false;

/** What the choices would make of the text. */
export const previews = () => choices().flatMap((c) => c.preview ?? []);

/** Changes the list and keeps the mark on the same choice. */
const put = (next: Choice[]) =>
  untrack(() => {
    const marked = choices()[index()];
    batch(() => {
      setChoices(next);
      if (marked)
        setIndex(
          next.findIndex(
            (c) => c.run && c.label === marked.label && c.text === marked.text && c.group === marked.group,
          ),
        );
    });
  });

export function moveChoice(step: number): void {
  // One place more than the choices: the text as it was.
  const places = [-1, ...choices().flatMap((c, i) => (c.run ? i : []))];
  byKey = true;
  setIndex(places[(places.indexOf(index()) + step + places.length) % places.length]);
}

/** Takes the marked choice. False when none is marked. */
export function pickChoice(): boolean {
  const run = choices()[index()]?.run;
  run?.();
  return !!run;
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

/** A row for each choice: why on the left, what on the right. Only the words that are not in `was` stand out. */
function Choices(props: { lang?: string; was?: string }) {
  const groups = createMemo(() => {
    const out: { title?: string; start: number; items: Choice[] }[] = [];
    choices().forEach((choice, i) => {
      const last = out[out.length - 1];
      if (last && last.title === choice.group) last.items.push(choice);
      else out.push({ title: choice.group, start: i, items: [choice] });
    });
    return out;
  });
  return (
    <div role="listbox" aria-label="Choices" aria-busy={choices().some((c) => !c.run)}>
      <Index each={groups()}>
        {(group) => (
          <>
            <Show when={group().title}>
              <h3 aria-hidden="true">{group().title}</h3>
            </Show>
            <ul role="group" aria-label={group().title} classList={{ "no-why": group().items.every((c) => !c.label) }}>
              <Index each={group().items}>
                {(choice, i) => {
                  const at = () => group().start + i;
                  return (
                    <li
                      class="row-of-two"
                      role="option"
                      aria-selected={index() === at()}
                      aria-disabled={!choice().run}
                      ref={(el) =>
                        createEffect(() => index() === at() && byKey && el.scrollIntoView({ block: "nearest" }))
                      }
                      onPointerMove={(e) => {
                        if (e.pointerType !== "mouse" || !choice().run) return;
                        byKey = false;
                        setIndex(at());
                      }}
                      onClick={() => choice().run?.()}
                    >
                      <span class="why">
                        {choice().label}
                        <Show when={choice().detail}>
                          <small>{choice().detail}</small>
                        </Show>
                      </span>
                      <Show
                        when={choice().text}
                        fallback={
                          <span class="ghost" aria-hidden="true">
                            {choice().ghost ?? "\u00a0"}
                          </span>
                        }
                      >
                        {(text) => (
                          <span
                            class="what"
                            lang={props.lang && bcp47(props.lang)}
                            dir={props.lang ? direction(props.lang) : undefined}
                          >
                            <Show when={props.was} fallback={text()}>
                              {(was) => (
                                <For each={pieces(was(), text())}>{(p) => (p.fresh ? <b>{p.text}</b> : p.text)}</For>
                              )}
                            </Show>
                          </span>
                        )}
                      </Show>
                    </li>
                  );
                }}
              </Index>
            </ul>
          </>
        )}
      </Index>
    </div>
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
const HOW = "Or say how: “for a friend”";

/** What every panel has: what it is, its content, and the keys that work in it. */
function Panel(props: {
  title: string;
  busy: boolean;
  problem?: string;
  wide?: boolean;
  /** Its choices are a word or two. */
  short?: boolean;
  /** What the arrows and Enter do, when there is something to choose. */
  keys?: [string, string];
  leave?: string;
  children: JSX.Element;
}) {
  return (
    <div class="panel" classList={{ wide: props.wide, short: props.short }}>
      <h3>
        {props.title}
        <Show when={props.busy}>
          <i class="thinking" role="status" aria-label="Working on it" />
        </Show>
      </h3>
      {props.children}
      <Show when={props.problem}>
        <p class="note" role="alert">
          {props.problem}
        </p>
      </Show>
      <div class="hints">
        <Show when={props.keys}>
          {(keys) => (
            <>
              <span>
                <kbd>↑↓</kbd>
                {keys()[0]}
              </span>
              <button disabled={!choices()[index()]?.run} onClick={pickChoice}>
                <kbd>↵</kbd>
                {keys()[1]}
              </button>
            </>
          )}
        </Show>
        <button onClick={() => setPanel(undefined)}>
          <kbd>Esc</kbd>
          {props.leave ?? "Close"}
        </button>
      </div>
    </div>
  );
}

const TRY: [string, string] = ["Try", "Use it"];
const KEEP = "Keep yours";
const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e));
const pairNow = () => ({ source: source(), from: from(), to: to() });

// ---- Other ways to say a word or a phrase

export function OptionsPanel(props: { range: Range; preview: Look; pick: (text: string) => void }) {
  const signal = useChoices(props.preview);
  const [busy, setBusy] = createSignal(true);
  const [problem, setProblem] = createSignal<string>();
  const [title, setTitle] = createSignal("Say it another way");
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
  // A phrase can be shorter or more formal. For a word or two, what sets each one apart says more.
  const few = words(said, now.to).length <= 2;
  const reasons = canAssist() && !few ? REASONS : [];

  const toChoice = ({ text, note, full }: Option): Choice | undefined => {
    // Sometimes the mark that ends the sentence comes along.
    const next = around[local.end];
    const trimmed = text.trim();
    const wording = /[.,;:!?…。]/.test(next) && trimmed.endsWith(next) ? trimmed.slice(0, -1) : trimmed;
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
      label: note?.trim() ?? "",
      text: wording,
      preview: { text: whole, pick: { start: at, end: at + wording.length } },
      run: () => props.pick(whole),
    };
  };

  // At once and for free: how the other engines put it, and the dictionary.
  const theirs = new Map<string, string[]>();
  for (const [engine, version] of Object.entries(versions())) {
    const wording = version.text !== now.text && counterpart(now.text, range, version.text);
    if (wording && wording.length < Math.max(80, said.length * 2))
      theirs.set(wording, [...(theirs.get(wording) ?? []), ENGINE_NAMES[engine as EngineId]]);
  }
  const engines = [...theirs].flatMap(([text, names]) => toChoice({ text, note: names.join(", ") }) ?? []);
  const quick: Option[] =
    words(now.source).length <= 2
      ? (now.extra?.dictionary.slice(0, 6) ?? []).map((d) => ({ text: d.word, note: d.back.slice(0, 3).join(", ") }))
      : [];

  /** The rows never move: what is on its way has its place from the start, and the other engines go last. */
  const show = (options: Option[], waiting: boolean, wish = "") => {
    const seen = new Set([said.toLowerCase()]);
    const found = options.filter((o) => {
      const key = o.text.trim().toLowerCase();
      return !seen.has(key) && seen.add(key);
    });
    const rows =
      reasons.length && !wish
        ? reasons.flatMap((reason): Choice | Choice[] => {
            const label = REWRITES[reason][0];
            const option = found.find((o) => o.reason === reason);
            return (option && toChoice({ ...option, note: label })) ?? (waiting ? { label, ghost: said } : []);
          })
        : found.flatMap((o) => toChoice(o) ?? []);
    if (waiting && !(reasons.length && !wish)) while (rows.length < (wish ? 3 : 6)) rows.push({ label: "" });
    const group = rows.length ? "From your other engines" : undefined;
    put([...rows, ...(wish ? [] : engines.map((c) => ({ ...c, group })))]);
  };

  let asking: AbortController | undefined;
  onCleanup(() => asking?.abort());
  const ask = async (wish: string) => {
    asking?.abort();
    const mine = (asking = new AbortController());
    const base = wish ? [] : quick;
    let found: Option[] = [];
    if (wish) setTitle(`“${wish}”`);
    setBusy(true);
    setProblem(undefined);
    show(base, true, wish);
    const got = (options: Option[]) => {
      if (mine.signal.aborted) return;
      found = options;
      show([...base, ...options], true, wish);
    };
    try {
      await phraseOptions(pairNow(), around, local, wish, reasons, got, mine.signal);
    } catch (e) {
      if (!isAbort(e)) setProblem(messageOf(e));
    }
    if (mine.signal.aborted) return;
    setBusy(false);
    show([...base, ...found], false, wish);
  };

  const wordsOnly = !canAssist() && /\s/.test(said);
  if (wordsOnly) setBusy(false);
  show(quick, !wordsOnly);
  // Moving over words with the arrow keys should not send a request for each.
  const wait = setTimeout(async () => {
    if (canAssist()) return ask("");
    if (wordsOnly) return;
    const found = await synonyms(said, now.to);
    if (signal.aborted) return;
    setBusy(false);
    show([...quick, ...found.map((text) => ({ text }))], false);
  }, 220);
  onCleanup(() => clearTimeout(wait));

  return (
    <Panel
      short={few}
      title={title()}
      busy={busy()}
      problem={problem()}
      keys={choices().length ? TRY : undefined}
      leave={choices().length ? KEEP : undefined}
    >
      <Choices lang={now.to} was={said} />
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
        <Wish placeholder={HOW} onSend={(wish) => void ask(wish)} />
      </Show>
    </Panel>
  );
}

// ---- Rewriting a whole text

const WAYS = "Three versions";
const HINTS: Record<Rewrite, string> = {
  fix: "Spelling and grammar, nothing else",
  natural: "As a native speaker would say it",
  shorter: "Only what matters",
  simpler: "Easy words, short sentences",
  formal: "Polite, for work or for a stranger",
  casual: "Relaxed, as to a friend",
};

export function RewritePanel(props: { on: "result" | "source"; preview: Look; pick: (text: string) => void }) {
  const signal = useChoices(props.preview);
  const own = () => props.on === "source";
  const start = () => (own() ? `Rewrite your text in ${languageName(from())}` : "Rewrite it");
  const [busy, setBusy] = createSignal(false);
  const [problem, setProblem] = createSignal<string>();
  const [title, setTitle] = createSignal(start());
  /** There are wordings to compare, and not only ways to change the text. */
  const [ways, setWays] = createSignal(false);

  const work = async (name: string, task: () => Promise<unknown>) => {
    setBusy(true);
    setTitle(name);
    setProblem(undefined);
    setIndex(-1);
    try {
      await task();
    } catch (e) {
      if (isAbort(e)) return;
      setProblem(messageOf(e));
      if (ways() && choices().length) setTitle(WAYS);
      else menu();
    } finally {
      setBusy(false);
    }
  };

  const change = (name: string, how: string) =>
    work(name, async () => {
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
    work(WAYS, async () => {
      setWays(true);
      const ghost = result()!.text;
      const show = (options: Option[], waiting = true) =>
        put([
          ...options.map(({ text, note }) => ({
            label: note ?? "",
            text,
            preview: { text },
            run: () => props.pick(text),
          })),
          ...Array.from({ length: waiting ? Math.max(0, 3 - options.length) : 0 }, () => ({ label: "", ghost })),
        ]);
      show([]);
      let found: Option[] = [];
      try {
        await otherWays(pairNow(), ghost, (options) => show((found = options)), signal);
      } finally {
        if (!signal.aborted) show(found, false);
      }
    });

  const kinds = (Object.keys(REWRITES) as Rewrite[]).filter((kind) => own() || kind !== "fix");
  const list = (): Choice[] => [
    ...(own() ? [] : [{ label: WAYS, text: "Compare them and choose", run: () => void more() }]),
    ...kinds.map((kind) => {
      const [label, how] = REWRITES[kind];
      return { label, text: HINTS[kind], run: () => void change(label, how) };
    }),
  ];
  const menu = () => {
    setWays(false);
    setTitle(start());
    put(list());
  };
  menu();

  return (
    <Panel
      title={title()}
      busy={busy()}
      problem={problem()}
      keys={ways() ? TRY : ["Choose", "Rewrite"]}
      leave={own() || ways() ? KEEP : undefined}
    >
      <Choices lang={ways() ? to() : undefined} was={ways() ? result()?.text : undefined} />
      <Wish focus placeholder={HOW} onSend={(how) => void change(`“${how}”`, how)} />
    </Panel>
  );
}

// ---- The same text by every engine

export function ComparePanel(props: { preview: Look }) {
  const signal = useChoices(props.preview);
  const engines = usable(from(), to());
  const [waiting, setWaiting] = createSignal<EngineId[]>(engines.filter((id) => !versions()[id]));
  const [problems, setProblems] = createSignal<string[]>([]);
  const about = { source: source(), from: from(), to: to() };
  const now = result()!;

  createEffect(() => {
    const said = versions();
    const missing = waiting();
    put(
      engines.flatMap((engine): Choice | Choice[] => {
        const label = ENGINE_NAMES[engine];
        const version = said[engine];
        if (!version) return missing.includes(engine) ? { label, ghost: now.text } : [];
        const run = () => {
          setPanel(undefined);
          setResult({ ...now, ...version, engine, before: now.text, state: "final", extra: undefined });
        };
        const used = now.engine === engine && now.text === version.text;
        return {
          label,
          detail: `${seconds(version.ms)}${used ? ", in use" : ""}`,
          text: version.text,
          preview: { text: version.text },
          run,
        };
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
    <Panel
      wide
      title="What each engine says"
      busy={!!waiting().length}
      problem={problems().join(" ") || undefined}
      keys={TRY}
      leave={KEEP}
    >
      <Choices lang={to()} was={now.text} />
      <Show when={engines.length < 2 && !waiting().length}>
        <p class="note">
          There is only one engine to compare. <button onClick={() => setView("settings")}>Add a key</button>
        </p>
      </Show>
    </Panel>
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
    <Panel wide title="Worth knowing" busy={busy()} problem={problem()}>
      <div class="talk" lang={bcp47(settings.notesLanguage)}>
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
      </div>
      <Wish focus placeholder="Ask about this translation" onSend={(q) => void ask(q)} />
    </Panel>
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
  const reader = engine && ` by ${engine === "device" ? "this device" : ENGINE_NAMES[engine]}`;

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
    <Panel wide title={`Read back${reader ?? ""}`} busy={!text() && !problem()} problem={problem()}>
      <p lang={bcp47(now.from)} dir={direction(now.from)}>
        {text() || "\u00a0"}
      </p>
    </Panel>
  );
}
