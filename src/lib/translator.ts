import { batch, createEffect, createMemo, createRoot, createSignal, on, untrack } from "solid-js";
import { listEntries, putEntry, type Entry } from "./db";
import {
  detectLanguage,
  deviceDownload,
  deviceProgress,
  deviceReady,
  deviceSupports,
  deviceTranslate,
  refreshStored,
  stored,
  storedKnown,
} from "./device";
import { pairsFor } from "./device/codes";
import {
  ENGINE_NAMES,
  EngineError,
  geminiInto,
  isAbort,
  paid,
  translateWith,
  turnedOn,
  usable,
  type EngineId,
  type Translation,
  googleHasKey,
} from "./engines";
import { full, pauseBefore, roomy } from "./engines/limits";
import { firstAnswer } from "./engines/race";
import { googleRests } from "./engines/google";
import { baseCode, sameLanguage, shortName } from "./languages";
import { glossary, setSettings, settings } from "./settings";
import { overDraft, wordCount } from "./text";

/**
 * The state of the page and the pipeline behind it: detect the language, show the on-device draft at once, then let
 * the best engine replace it when the typing pauses.
 */

export type Result = Translation & {
  source: string;
  from: string;
  to: string;
  engine: EngineId;
  /** Milliseconds the engine took. */
  ms: number;
  /** "draft": on-device, a better one is coming. "partial": arriving. "final": done. */
  state: "draft" | "partial" | "final";
  /** What was shown before, to mark what changed. */
  before?: string;
  /** The same translation seen from its other side, after the cursor moved there. */
  crossed?: boolean;
};

export const [source, setSourceText] = createSignal("");
const [fromChoice, setFromChoice] = createSignal<string>();
const [detected, setDetected] = createSignal<string>();
export { fromChoice };

export const from = createMemoRoot(() => fromChoice() ?? detected() ?? settings.languages[0]);
export const to = createMemoRoot(() => targetFor(from()));

export const [result, setResult] = createSignal<Result>();
/** An engine is at work and what is shown is not its answer yet. */
export const [working, setWorking] = createSignal(false);
/** A sentence for the person, with something to do about it. */
export type Notice = { text: string; action?: { label: string; run: () => void } };
export const [notice, setNotice] = createSignal<Notice>();
export const [others, setOthers] = createSignal<{ to: string; text: string }[]>([]);

/** What each engine said about the text on screen, to compare them and to offer their wording. */
export const [versions, setVersions] = createSignal<Partial<Record<EngineId, { text: string; ms: number }>>>({});
let versionsOf = "";
export function addVersion(
  engine: EngineId,
  about: { source: string; to: string },
  version: { text: string; ms: number },
) {
  const key = JSON.stringify([about.source, about.to]);
  setVersions((old) => ({ ...(key === versionsOf ? old : {}), [engine]: version }));
  versionsOf = key;
}

function createMemoRoot<T>(read: () => T): () => T {
  return createRoot(() => createMemo(read));
}

/** The language a text in this one is translated into: the last one chosen for it, or the first that differs. */
export function targetFor(language: string): string {
  const last = settings.targets[baseCode(language)];
  if (last && !sameLanguage(last, language)) return last;
  return settings.languages.find((l) => !sameLanguage(l, language)) ?? (baseCode(language) === "en" ? "es" : "en");
}

/** The languages offered as a target, in a stable order. */
export const targets = createMemoRoot(() => {
  const mine = settings.languages.filter((l) => !sameLanguage(l, from()));
  return mine.includes(to()) ? mine : [to(), ...mine];
});

export function chooseTarget(code: string): void {
  if (sameLanguage(code, from())) {
    // Asking for the language the text is already in means the other way round.
    if (result() && result()!.to !== code) swap();
    return;
  }
  setSettings("targets", baseCode(from()), code);
}

/** Fixes the language of the text, or goes back to detecting it. */
export function chooseSource(code: string | undefined): void {
  setFromChoice(code);
  if (!code) void type(source());
}

// ---- Editing

let typed = 0;
let typedAt = 0;
/** False while the person is typing: half a sentence is not worth a request. */
const still = () => performance.now() - typedAt > 400 || awaited === typed;
/** The text that someone is already waiting for, for example to copy it. */
let awaited = 0;
/** The turn whose language is still being found. */
let detecting = 0;

/** New text in the editor. `whole` is for text that arrives at once, which does not need to wait for a pause. */
export async function type(text: string, whole = false): Promise<void> {
  const turn = ++typed;
  if (!whole) typedAt = performance.now();
  if (!text.trim()) {
    batch(() => {
      setSourceText(text);
      setResult(undefined);
      setOthers([]);
      setNotice(undefined);
      setDetected(undefined);
    });
    cancel();
    entry = undefined;
    return;
  }
  setSourceText(text);
  // One or two letters say nothing about the language.
  if (!fromChoice() && (text.trim().length > 2 || /[^\p{Script=Latin}\P{L}]/u.test(text))) {
    detecting = turn;
    const detected = detectLanguage(text, settings.languages)
      .catch(() => undefined)
      .then((found) => {
        if (found && turn === typed) setDetected(found);
      });
    // Right after opening the page the detector is still loading. Start with the best guess; the effect below
    // translates again if it was wrong.
    await Promise.race([detected, new Promise((go) => setTimeout(go, 250))]);
    if (turn !== typed) return;
    detecting = 0;
  }
  update(whole || awaited === turn);
}

/** Replaces the text, for example from the history, and tells the editor about it. */
export function load(text: string, language?: string, target?: string): void {
  batch(() => {
    setFromChoice(undefined);
    if (language) setDetected(language);
    if (language && target) setSettings("targets", baseCode(language), target);
  });
  void type(text, true);
}

export function swap(): void {
  const now = result();
  const [a, b] = [from(), to()];
  batch(() => {
    if (fromChoice()) setFromChoice(b);
    setSettings("targets", baseCode(b), a);
  });
  if (now) load(now.text, b, a);
  else setDetected(b);
}

/** The cursor is in the second column: what is written there is translated into the first. */
export const [crossed, setCrossed] = createSignal(false);
/** The language was being detected before the cursor moved. */
let wasDetecting = true;

/**
 * Moves the cursor to the other text. Both stay where they are; only their parts change, so the one that was the
 * translation can now be edited. False when there is no translation to write in.
 */
export async function cross(): Promise<boolean> {
  const text = source();
  const now = text.trim() ? await settled() : undefined;
  if (source() !== text || (text.trim() && (now?.source !== text || now.state !== "final"))) return false;
  typed++;
  cancel();
  undone.length = 0;
  const [a, b] = [from(), to()];
  if (now) {
    const other: Result = { ...now, source: now.text, text, from: b, to: a, before: undefined, crossed: true };
    finished.set(keyOf(other.source, b, a, usable(b, a, "live")[0]), other);
  }
  batch(() => {
    if (!crossed()) wasDetecting = !fromChoice();
    // The second column has a language of its own. The first one goes back to detecting it.
    setFromChoice(!crossed() || !wasDetecting ? b : undefined);
    setDetected(b);
    setCrossed(!crossed());
    setSettings("targets", baseCode(b), a);
    if (now) setSourceText(now.text);
  });
  return true;
}

/** Back to writing in the first column. */
export function uncross(): void {
  if (!crossed()) return;
  batch(() => {
    setCrossed(false);
    if (wasDetecting) setFromChoice(undefined);
  });
}

// ---- Translating

export const shared = () => ({ tone: settings.tone, instructions: settings.instructions, glossary: glossary() });

/** Finished translations of this session, so going back to a text is instant. */
const finished = new Map<string, Result>();
const keyOf = (text: string, a: string, b: string, engine: EngineId | undefined) =>
  JSON.stringify([
    text,
    a,
    b,
    engine,
    settings.tone,
    settings.instructions,
    settings.glossary,
    settings.geminiModel,
    settings.cohereModel,
  ]);

let controller: AbortController | undefined;
let draftTimer: ReturnType<typeof setTimeout>;
let finalTimer: ReturnType<typeof setTimeout>;
let afterTimer: ReturnType<typeof setTimeout>;
/** The engines have been asked about the text on the page. */
let asking = false;
/** Resolves when the running translation is done; see `settled`. */
let done: { promise: Promise<void>; resolve: () => void } | undefined;

function cancel(): void {
  controller?.abort();
  asking = false;
  clearTimeout(draftTimer);
  clearTimeout(finalTimer);
  clearTimeout(afterTimer);
  setWorking(false);
  done?.resolve();
  done = undefined;
}

export function update(now = false): void {
  cancel();
  const text = source();
  if (!text.trim()) return;
  const [a, b] = [from(), to()];
  const order = usable(a, b, "live");
  const known = finished.get(keyOf(text, a, b, order[0]));
  if (known) {
    batch(() => {
      setResult({ ...known, before: undefined });
      setNotice(undefined);
    });
    return after();
  }

  let resolve = () => {};
  done = { promise: new Promise<void>((r) => (resolve = r)), resolve: () => resolve() };
  controller = new AbortController();
  const { signal } = controller;

  if (order.includes("device")) {
    // A finished word is translated at once; half a word waits a moment, because it only makes the text flicker.
    const wait = now || /[\s\p{P}]$/u.test(text) ? 0 : 220;
    draftTimer = setTimeout(() => void draft(text, a, b, order[0] === "device", signal), wait);
  }
  if (order[0] === "device") return;
  if (!order.length) return void missing(a, b);
  setWorking(true);
  prepare();
  // Drafts from the device appear meanwhile.
  const pause = now && !full(order[0], paid(order[0])) ? 0 : pauseBefore(order[0], paid(order[0]));
  finalTimer = setTimeout(() => void final(text, a, b, order, signal), pause);
}

async function draft(text: string, a: string, b: string, last: boolean, signal: AbortSignal): Promise<void> {
  const start = performance.now();
  try {
    const answer = await deviceTranslate([text], a, b, true);
    if (!answer || signal.aborted || result()?.state === "partial") return;
    if (!last && result()?.state === "final" && result()?.source === text && result()?.to === b) return;
    const ms = performance.now() - start;
    show({ text: answer[0], source: text, from: a, to: b, engine: "device", ms, state: last ? "final" : "draft" });
    if (last) finish();
    else void showOthers(true, signal);
  } catch (e) {
    if (last && !signal.aborted) fail(e);
  }
}

async function final(text: string, a: string, b: string, order: EngineId[], signal: AbortSignal): Promise<void> {
  asking = true;
  const start = performance.now();
  const began = new Map<EngineId, number>();
  let problem: Error;
  try {
    const { id, answer, problems } = await firstAnswer<EngineId, Translation>(
      order,
      (engine, signal, speak) => {
        began.set(engine, performance.now());
        const onPartial = (partial: string) =>
          speak() && showPartial(partial, { source: text, from: a, to: b, engine, ms: 0 });
        return translateWith(engine, { text, from: a, to: b, ...shared() }, { signal, onPartial });
      },
      signal,
      // Its draft is on the page already, so a slow engine is still worth waiting for.
      { reserve: "device" },
    );
    const ms = performance.now() - (began.get(id) ?? start);
    show({ ...answer, source: text, from: a, to: b, engine: id, ms, state: "final" });
    // A full or slow engine needs no words when another one answered; a wrong key does.
    const wrong = problems.find((p) => p instanceof EngineError && p.kind === "key");
    if (wrong) setNotice({ text: wrong.message });
    return finish();
  } catch (e) {
    if (isAbort(e) || signal.aborted) return;
    problem = e as Error;
  }
  // On a first visit the on-device engine is not here yet. Fetching it is better than an error.
  if (result()?.source !== text && canFetch(a, b)) {
    setWorking(false);
    return fetchLanguage(a, b, settings.download === "auto");
  }
  fail(problem);
}

function show(next: Result): void {
  const now = result();
  const comparable = now && now.source === next.source && now.to === next.to && now.text !== next.text;
  batch(() => {
    addVersion(next.engine, next, { text: next.text, ms: next.ms });
    setResult({ ...next, before: comparable ? now.text : undefined });
    if (next.state === "final") {
      setNotice(undefined);
      setWorking(false);
    }
  });
  if (next.state !== "final") return;
  if (finished.size > 300) finished.clear();
  finished.set(keyOf(next.source, next.from, next.to, next.engine), next);
}

let frame = 0;
let drafted: { source: string; to: string; text: string } | undefined;
function showPartial(partial: string, about: Omit<Result, "text" | "state">): void {
  cancelAnimationFrame(frame);
  frame = requestAnimationFrame(() => {
    const now = result();
    if (!working() || source() !== about.source) return;
    if (now?.state === "draft" && now.source === about.source)
      drafted = { source: now.source, to: now.to, text: now.text };
    const base = drafted?.source === about.source && drafted.to === about.to ? drafted.text : undefined;
    setResult({ ...about, text: base ? overDraft(partial, base, about.to) : partial, state: "partial" });
  });
}

function finish(): void {
  cancelAnimationFrame(frame);
  done?.resolve();
  done = undefined;
  after();
}

function fail(e: unknown): void {
  batch(() => {
    setWorking(false);
    setNotice({
      text: e instanceof Error ? e.message : String(e),
      action: { label: "Try again", run: () => update(true) },
    });
    // Better the draft than nothing.
    setResult((r) => (r && r.source === source() ? { ...r, state: "final" } : undefined));
  });
  done?.resolve();
  done = undefined;
}

/** No engine can do this direction right now. Get the on-device one, or say what is missing. */
async function missing(a: string, b: string): Promise<void> {
  setResult(undefined);
  if (!storedKnown()) {
    await refreshStored();
    return update(true);
  }
  if (canFetch(a, b)) return fetchLanguage(a, b, settings.download === "auto");
  done?.resolve();
  setNotice({
    text:
      googleRests() ?? `None of your engines translates ${shortName(a)} into ${shortName(b)}. Add a key in settings.`,
  });
}

const canFetch = (a: string, b: string) => turnedOn("device") && deviceSupports(a, b) && !deviceReady(a, b);

async function fetchLanguage(a: string, b: string, now: boolean): Promise<void> {
  const names = `${shortName(a)} and ${shortName(b)}`;
  const run = async () => {
    setNotice(undefined);
    try {
      await deviceDownload(a, b);
      if (source().trim() && from() === a && to() === b && result()?.source !== source()) update(true);
    } catch (e) {
      if (result()?.source !== source()) fail(e);
    }
  };
  if (now) return run();
  const size = pairsFor(a, b).length * 27;
  setNotice({ text: `Verso can translate ${names} on this device.`, action: { label: `Download ${size} MB`, run } });
}

/** Waits for the translation of the current text, without the pause. */
export async function settled(): Promise<Result | undefined> {
  const ready = () => result()?.state === "final" && result()?.source === source() && !working();
  if (ready() || !source().trim()) return result();
  awaited = typed;
  if (working() && !asking && detecting !== typed && controller && !controller.signal.aborted) {
    clearTimeout(finalTimer);
    const [a, b] = [from(), to()];
    void final(source(), a, b, usable(a, b, "live"), controller.signal);
  }
  // It can start again meanwhile, when the language turns out to be another one.
  const until = performance.now() + 8000;
  while (!ready() && source().trim() && performance.now() < until && (working() || !notice()))
    await Promise.race([done?.promise, new Promise((go) => setTimeout(go, 60))]);
  return result();
}

// ---- Afterwards: other languages, history and getting ready for the next text

function after(): void {
  clearTimeout(afterTimer);
  const signal = (controller ??= new AbortController()).signal;
  const live = signal.aborted ? (controller = new AbortController()).signal : signal;
  void showOthers(false, live);
  afterTimer = setTimeout(() => {
    void remember();
    prepare();
  }, 1200);
}

async function showOthers(quick: boolean, signal: AbortSignal): Promise<void> {
  const text = source();
  const a = from();
  const wanted = settings.others && text.length < 1500 ? targets().filter((l) => l !== to()) : [];
  setOthers((old) => old.filter((o) => wanted.includes(o.to)));
  // The cursor only moved, so what is there still says the same.
  if (result()?.crossed && others().length === wanted.length) return;
  const put = (to: string, said: string) =>
    !signal.aborted &&
    setOthers((old) => wanted.flatMap((l) => (l === to ? [{ to: l, text: said }] : old.filter((o) => o.to === l))));
  // They are an extra: what goes wrong here is not worth a message, because the translation itself reports problems.
  const ask = (engine: EngineId, to: string) =>
    translateWith(engine, { text, from: a, to, ...shared() }, { signal }).then(
      (answer) => put(to, answer.text),
      () => undefined,
    );

  const onDevice = wanted.filter((l) => deviceReady(a, l) && usable(a, l, "live").includes("device"));
  void Promise.all(onDevice.map((l) => ask("device", l)));
  if (quick) return;

  // A better wording, once the person has really stopped. It never costs more than one request of Gemini.
  await new Promise((go) => setTimeout(go, 700));
  if (signal.aborted) return;
  const forGemini: string[] = [];
  for (const l of wanted) {
    const able = usable(a, l, "live");
    if (able.includes("deepl")) void ask("deepl", l);
    else if (able.includes("gemini") && roomy("gemini", paid("gemini"))) forGemini.push(l);
    else if (able.includes("google") && googleHasKey()) void ask("google", l);
    else if (!onDevice.includes(l)) setOthers((old) => old.filter((o) => o.to !== l));
  }
  if (!forGemini.length) return;
  const said = await geminiInto(forGemini, { text, from: a, ...shared() }, { signal }).catch(() => ({}));
  for (const [l, words] of Object.entries(said)) put(l, words);
}

/** Gets the on-device engine for the languages in use, so the next text has an instant draft. */
function prepare(): void {
  if (!storedKnown()) return void refreshStored().then(prepare);
  const [a, b] = [from(), to()];
  const { saveData } = (navigator as { connection?: { saveData?: boolean } }).connection ?? {};
  const wanted =
    settings.engines.some((e) => e.id === "device" && e.mode === "live") && settings.download === "auto" && !saveData;
  const mine = [a, b].every((l) => settings.languages.some((m) => sameLanguage(m, l)));
  if (wanted && mine && deviceSupports(a, b) && !deviceReady(a, b) && deviceProgress(a, b) === undefined)
    void deviceDownload(a, b).catch(() => undefined);
}

let entry: Entry | undefined;

/** Keeps the translation in the history. Edits of the same text replace each other. */
export async function remember(saved?: boolean): Promise<Entry | undefined> {
  const now = untrack(result);
  if (!now || now.state !== "final" || ((now.crossed || !settings.history) && saved === undefined)) return entry;
  const same = entry && related(entry.source, now.source) && entry.from === now.from && entry.to === now.to;
  const changed = !same || entry!.source !== now.source || entry!.text !== now.text;
  if (!changed && (saved === undefined || saved === entry!.saved)) return entry;
  // A saved translation is not overwritten by what is typed next.
  if (!(same && (!entry!.saved || entry!.source === now.source)))
    // The same text translated again moves up instead of appearing twice.
    entry = (await listEntries()).find((e) => e.source === now.source && e.from === now.from && e.to === now.to);
  entry = {
    id: entry?.id ?? crypto.randomUUID(),
    at: Date.now(),
    source: now.source,
    text: now.text,
    from: now.from,
    to: now.to,
    engine: ENGINE_NAMES[now.engine],
    saved: saved ?? entry?.saved ?? false,
  };
  setSavedNow(entry.saved);
  await putEntry(entry);
  return entry;
}

/** Whether the translation on screen is in the saved ones. */
export const [savedNow, setSavedNow] = createSignal(false);

export async function toggleSaved(): Promise<boolean> {
  await settled();
  return !!(await remember(!savedNow()))?.saved;
}

function related(a: string, b: string): boolean {
  const shorter = Math.min(a.length, b.length);
  let common = 0;
  while (common < shorter && a[common] === b[common]) common++;
  return common >= shorter / 2;
}

// ---- Changing the translation by hand or with an assistant

const undone: string[] = [];

export function replaceResult(text: string): void {
  const now = result();
  if (!now || now.text === text) return;
  undone.push(now.text);
  setResult({ ...now, text, before: now.text, state: "final", crossed: false });
  clearTimeout(afterTimer);
  afterTimer = setTimeout(() => void remember(), 600);
}

export function undoResult(): boolean {
  const now = result();
  const before = undone.pop();
  if (!now || before === undefined) return false;
  setResult({ ...now, text: before, before: now.text });
  return true;
}

export const isWord = () => source().trim().length < 40 && wordCount(source()) <= 2;

/** A percentage while the languages on screen are being downloaded. */
export const downloading = createMemoRoot(() => {
  const at = deviceProgress(from(), to());
  return at === undefined ? undefined : Math.round(at * 100);
});

createRoot(() => {
  // Anything that changes how the same text is translated.
  createEffect(
    on(
      [
        from,
        to,
        () => settings.tone,
        () => settings.instructions,
        () => settings.glossary,
        () => settings.geminiModel,
        () => settings.cohereModel,
        () => JSON.stringify([settings.engines, settings.keys]),
      ],
      () => source().trim() && update(still()),
      { defer: true },
    ),
  );
  createEffect(
    on(result, (now) => {
      if (!now || now.source !== entry?.source || now.to !== entry?.to) setSavedNow(false);
      if (!now) undone.length = 0;
    }),
  );
  // Finished downloading while the person was looking at a slower engine: show its draft until that one answers.
  createEffect(
    on(
      stored,
      () => {
        if (!source().trim() || result()) return;
        const [a, b] = [from(), to()];
        if (!working() || !controller) update(still());
        else if (deviceReady(a, b)) void draft(source(), a, b, false, controller.signal);
      },
      { defer: true },
    ),
  );
});

/** Starts the engine and loads the most likely languages before the first key is pressed. */
export async function warmUp(): Promise<void> {
  await detectLanguage("hola", settings.languages).catch(() => undefined);
  await refreshStored().catch(() => undefined);
  const [a, b] = [from(), to()];
  if (deviceReady(a, b)) await deviceTranslate(["Hola"], a, b).catch(() => undefined);
}
