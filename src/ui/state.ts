import { createSignal } from "solid-js";
import type { Range } from "../lib/text";

export type View = "translate" | "history" | "settings" | "file";
/** Full-page lists to choose from: actions, or a language. */
export type Chooser = "actions" | "from" | "to" | "add-language";
/** What is open inside the translation. */
export type Panel =
  | { kind: "options"; range: Range }
  | { kind: "rewrite"; on: "result" | "source" }
  | { kind: "compare" }
  | { kind: "ask" }
  | { kind: "back" };

export const [view, setView] = createSignal<View>("translate");
export const [chooser, setChooser] = createSignal<Chooser>();
export const [panel, setPanel] = createSignal<Panel>();
export const [file, setFile] = createSignal<File>();

/** While the person types, everything but the text steps back. */
export const [typing, setTyping] = createSignal(false);
let rest: ReturnType<typeof setTimeout>;
export function keepTyping(): void {
  setTyping(true);
  clearTimeout(rest);
  rest = setTimeout(() => setTyping(false), 1400);
}
export function stopTyping(): void {
  clearTimeout(rest);
  setTyping(false);
}

/** A word or two at the foot of the page, for a moment. */
export const [flash, setFlash] = createSignal<string>();
let fade: ReturnType<typeof setTimeout>;
export function say(text: string): void {
  setFlash(text);
  clearTimeout(fade);
  fade = setTimeout(() => setFlash(undefined), Math.max(1600, text.length * 55));
}

/** Goes up when the translation was copied, to run the sweep over it. */
export const [copies, setCopies] = createSignal(0);

/** The editor registers how to focus it and how to replace its text. */
export const editor: { focus: () => void; set: (text: string) => void } = { focus: () => {}, set: () => {} };

export function openFile(next: File | undefined): void {
  if (!next) return;
  setPanel(undefined);
  setFile(next);
  setView("file");
}

export const isMac = /mac|iphone|ipad/i.test(navigator.platform || navigator.userAgent);
