import { batch } from "solid-js";
import { canAssist, usable } from "../lib/engines";
import { languageName, ownName } from "../lib/languages";
import { isPrivate, RAYCAST_CONNECT } from "../lib/account";
import { isDark, setSettings, settings } from "../lib/settings";
import { dictate, listening, speak, speaking, stopSpeaking } from "../lib/speech";
import {
  chooseTarget,
  cross,
  from,
  load,
  result,
  savedNow,
  setNotice,
  settled,
  source,
  swap,
  targets,
  to,
  toggleSaved,
  type as typeText,
  uncross,
  undoResult,
} from "../lib/translator";
import { isMac, editor, chooser, openFile, panel, say, setChooser, setCopies, setPanel, setView, view } from "./state";

export type ActionId =
  | "copy"
  | "listen"
  | "rewrite"
  | "save"
  | "ask"
  | "compare"
  | "back"
  | "swap"
  | "cross"
  | "words"
  | "into"
  | "from"
  | "tone"
  | "undo"
  | "fix"
  | "listen-source"
  | "dictate"
  | "open"
  | "theme"
  | "raycast"
  | "history"
  | "settings"
  | "link"
  | "clear";

export type Action = { id: ActionId; label: () => string; key: string; run: () => void };

const need = (run: () => void) => () => (result() ? run() : say("Write something first"));
const smart = (run: () => void) => () =>
  canAssist()
    ? run()
    : setNotice({
        text: "This needs Gemini or Cohere.",
        action: { label: "Set it up", run: () => setView("settings") },
      });
const toggle = (next: Parameters<typeof setPanel>[0] & object) => () =>
  setPanel((now) => (now?.kind === (next as { kind: string }).kind ? undefined : (next as ReturnType<typeof panel>)));

export const ACTIONS: Action[] = [
  { id: "copy", label: () => "Copy", key: "c", run: () => void copy() },
  {
    id: "listen",
    label: () => (speaking()?.what === "result" ? "Stop" : "Listen"),
    key: "l",
    run: need(() => read("result")),
  },
  { id: "rewrite", label: () => "Rewrite", key: "r", run: need(smart(toggle({ kind: "rewrite", on: "result" }))) },
  { id: "save", label: () => (savedNow() ? "Saved" : "Save"), key: "s", run: need(() => void save()) },
  { id: "ask", label: () => "Explain", key: "q", run: need(smart(toggle({ kind: "ask" }))) },
  { id: "compare", label: () => "Compare engines", key: "m", run: need(toggle({ kind: "compare" })) },
  { id: "back", label: () => "Read it back", key: "w", run: need(toggle({ kind: "back" })) },
  { id: "swap", label: () => "Swap languages", key: "x", run: swapNow },
  { id: "cross", label: () => "Write in the other text", key: "", run: () => void crossOver() },
  {
    id: "words",
    label: () => "Go to the words of the translation",
    key: "g",
    run: need(() => document.querySelector<HTMLElement>(".out")?.focus()),
  },
  { id: "into", label: () => "Translate into another language", key: "i", run: () => setChooser("to") },
  { id: "from", label: () => "Set the language of your text", key: "I", run: () => setChooser("from") },
  { id: "tone", label: () => `Change tone, now ${TONES[settings.tone].toLowerCase()}`, key: "t", run: nextTone },
  {
    id: "undo",
    label: () => "Undo the last change",
    key: "z",
    run: () => void (undoResult() || say("Nothing to undo")),
  },
  {
    id: "fix",
    label: () => "Fix or rewrite your own text",
    key: "R",
    run: need(smart(toggle({ kind: "rewrite", on: "source" }))),
  },
  {
    id: "listen-source",
    label: () => (speaking()?.what === "source" ? "Stop" : "Listen to your own text"),
    key: "L",
    run: need(() => read("source")),
  },
  { id: "dictate", label: () => (listening() ? "Stop dictating" : "Dictate"), key: "v", run: startDictation },
  { id: "open", label: () => "Open an image or document", key: "o", run: pickFile },
  {
    id: "theme",
    label: () => (isDark() ? "Light theme" : "Dark theme"),
    key: "d",
    run: () => setSettings("theme", isDark() ? "light" : "dark"),
  },
  // The extension uses the keys of a private copy.
  ...(isPrivate
    ? [
        {
          id: "raycast" as const,
          label: () => "Connect Raycast",
          key: "",
          run: () => (location.href = RAYCAST_CONNECT),
        },
      ]
    : []),
  { id: "history", label: () => "History", key: "y", run: () => go("history") },
  { id: "settings", label: () => "Settings", key: ",", run: () => go("settings") },
  { id: "link", label: () => "Copy a link to this translation", key: "u", run: need(() => void copyLink()) },
  { id: "clear", label: () => "Clear", key: "", run: clear },
];

export const TONES = { auto: "Neutral", informal: "Informal", formal: "Formal" };

export const action = (id: ActionId) => ACTIONS.find((a) => a.id === id)!;
export const keyFor = (a: Action) => settings.shortcuts[a.id] ?? a.key;

/** The shortcut as it is pressed where the person is: a plain letter, or with a modifier inside a text. */
export function keyLabel(a: Action, inText: boolean): string {
  if (a.id === "clear") return "Esc";
  if (a.id === "cross") return "Tab";
  if (a.id === "copy" && inText && settings.enter === "copy") return "↵";
  const key = keyFor(a);
  if (!key) return "";
  const shift = key !== key.toLowerCase();
  if (!inText) return `${shift ? (isMac ? "⇧" : "Shift ") : ""}${key.toUpperCase()}`;
  return isMac ? `⌃${shift ? "⇧" : ""}${key.toUpperCase()}` : `Alt ${shift ? "Shift " : ""}${key.toUpperCase()}`;
}

/** Copies as soon as the final translation is there; pressed early, it waits for it. */
export async function copy(): Promise<void> {
  if (!source().trim()) return;
  const text = settled().then((r) => r?.text ?? "");
  try {
    // A promise keeps the permission of the key press while the engine answers.
    await navigator.clipboard.write([
      new ClipboardItem({ "text/plain": text.then((t) => new Blob([t], { type: "text/plain" })) }),
    ]);
  } catch {
    await navigator.clipboard.writeText(await text).catch(() => undefined);
  }
  if (!(await text)) return;
  setCopies((n) => n + 1);
  say("Copied");
  if (settings.afterCopy === "clear") setTimeout(clear, 500);
}

function read(what: "source" | "result"): void {
  const now = result()!;
  const problem = what === "result" ? speak(now.text, now.to, what) : speak(source(), from(), what);
  if (problem) say(problem);
}

async function save(): Promise<void> {
  say((await toggleSaved()) ? "Saved" : "No longer saved");
}

export function swapNow(): void {
  const next = result()?.text;
  setPanel(undefined);
  swap();
  if (next) editor.set(next);
  editor.focus();
}

/** Tab: the cursor goes to the other text, in the other language. */
export async function crossOver(): Promise<void> {
  setPanel(undefined);
  if (await cross()) editor.set(source());
  editor.focus();
}

function nextTone(): void {
  const order = ["auto", "informal", "formal"] as const;
  const next = order[(order.indexOf(settings.tone) + 1) % order.length];
  setSettings("tone", next);
  say(`${TONES[next]} tone`);
}

let before = "";
/** Clears the page. The up arrow in an empty editor brings the text back. */
export function clear(): void {
  before = source() || before;
  stopSpeaking();
  setPanel(undefined);
  editor.set("");
  uncross();
  void typeText("");
  editor.focus();
}

export function bringBack(): boolean {
  if (!before) return false;
  editor.set(before);
  load(before);
  return true;
}

function startDictation(): void {
  void dictate(
    from(),
    (text) => {
      editor.set(text);
      void typeText(text);
    },
    say,
  );
}

export function pickFile(): void {
  const input = document.createElement("input");
  input.type = "file";
  input.accept = "image/*,.pdf,.docx,.pptx,.xlsx,.txt,.md,.srt,.vtt,.json,.csv,.html,.htm";
  input.onchange = () => openFile(input.files?.[0]);
  input.click();
}

export function go(next: "history" | "settings"): void {
  batch(() => {
    setPanel(undefined);
    setChooser(undefined);
    setView((now) => (now === next ? "translate" : next));
  });
  if (view() === "translate") queueMicrotask(() => editor.focus());
}

export function home(): void {
  batch(() => {
    setChooser(undefined);
    setView("translate");
  });
  queueMicrotask(() => editor.focus());
}

async function copyLink(): Promise<void> {
  // After the # so the text never reaches a server.
  const link = `${location.origin}/#${new URLSearchParams({ q: source(), from: from(), to: to() })}`;
  await navigator.clipboard.writeText(link);
  say("Link copied");
}

/** Actions and languages for the ⌘K list. */
export type Item = { label: string; note?: string; key?: string; run: () => void };

export function searchActions(query: string): Item[] {
  const wanted = query.trim().toLowerCase();
  const actions = ACTIONS.map((a) => ({ label: a.label(), key: keyLabel(a, true), run: a.run }));
  if (!wanted) return actions;
  const starts = (s: string) => s.toLowerCase().startsWith(wanted) || s.toLowerCase().includes(` ${wanted}`);
  const languages = targets()
    .concat(settings.languages)
    .filter((l, i, all) => all.indexOf(l) === i && l !== from() && (starts(languageName(l)) || starts(ownName(l))))
    .map((l) => ({ label: `Translate into ${languageName(l)}`, run: () => chooseTarget(l) }));
  return [...languages, ...actions.filter((a) => starts(a.label))];
}

export const engineCount = () => usable(from(), to()).length;

// ---- Keys

const typingIn = (target: EventTarget | null) =>
  target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName));

/** The letter pressed, also on keyboards with another alphabet. */
function letter(e: KeyboardEvent): string {
  if (/^[a-z0-9,.?]$/i.test(e.key)) return e.key;
  const found = /^(?:Key|Digit)(\w)$/.exec(e.code)?.[1] ?? (e.code === "Comma" ? "," : "");
  return e.shiftKey ? found : found.toLowerCase();
}

/** Shortcuts that work everywhere. Lists and the editor handle their own keys first. */
export function onKey(e: KeyboardEvent): void {
  if (e.defaultPrevented || e.isComposing) return;
  const command = isMac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.altKey;
  if (command && e.key.toLowerCase() === "k") {
    e.preventDefault();
    return void setChooser((c) => (c ? undefined : "actions"));
  }
  if (e.key === "Escape") {
    e.preventDefault();
    return escape();
  }
  if (chooser()) return;
  // Nothing has the focus, for example after a click on the empty page.
  if (e.key === "Tab" && !e.shiftKey && e.target === document.body && view() === "translate") {
    e.preventDefault();
    return editor.focus();
  }

  const inText = typingIn(e.target);
  const modified = isMac ? e.ctrlKey && !e.metaKey && !e.altKey : e.altKey && !e.ctrlKey && !e.metaKey;
  const plain = !e.ctrlKey && !e.metaKey && !e.altKey;
  if (!(modified || (plain && !inText))) return;
  const key = letter(e);
  if (!key) return;

  if (key === "?") {
    e.preventDefault();
    return void setChooser("actions");
  }
  if (view() !== "translate" && !["y", ",", "o", keyFor(action("theme"))].includes(key)) return;
  if (/^[1-9]$/.test(key)) {
    const target = targets()[Number(key) - 1];
    if (!target) return;
    e.preventDefault();
    return chooseTarget(target);
  }
  const found = ACTIONS.find((a) => keyFor(a) && keyFor(a) === key);
  if (!found) return;
  e.preventDefault();
  found.run();
}

/** Closes the innermost open thing; with nothing open, clears the text. */
export function escape(): void {
  if (chooser()) {
    setChooser(undefined);
    if (view() === "translate") editor.focus();
  } else if (view() !== "translate") home();
  else if (panel()) {
    setPanel(undefined);
  } else if (speaking()) stopSpeaking();
  else if (document.activeElement?.classList.contains("out")) editor.focus();
  else clear();
}
