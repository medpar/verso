import { createEffect, createRoot, createSignal } from "solid-js";
import { createStore, reconcile, unwrap } from "solid-js/store";
import { baseCode, normalizeCode } from "./languages";
import type { EngineId, Tone } from "./engines/types";

/** "live": runs as you type. "ask": runs when you ask for it. */
export type EngineMode = "live" | "ask" | "off";
export type KeyedEngine = Exclude<EngineId, "device">;

export type Settings = {
  /** Your languages in order. Text in the first goes to the second; everything else goes to the first. */
  languages: string[];
  /** The language each language was last translated into. */
  targets: Record<string, string>;
  /** Best first. The first one that works gives the translation. */
  engines: { id: EngineId; mode: EngineMode }[];
  keys: Record<KeyedEngine, string>;
  geminiModel: string;
  /** The free plan has a limit per minute that Verso stays below. */
  geminiPlan: "free" | "paid";
  cohereModel: string;
  /** Whether the on-device engine fetches a language by itself the first time it is needed. */
  download: "auto" | "ask";
  tone: Tone;
  instructions: string;
  /** One "term = translation" per line. */
  glossary: string;
  notesLanguage: string;
  enter: "copy" | "newline";
  afterCopy: "keep" | "clear";
  startWith: "nothing" | "clipboard";
  others: boolean;
  history: boolean;
  theme: "light" | "dark" | "auto";
  size: "small" | "medium" | "large";
  focus: boolean;
  voiceSpeed: number;
  /** Letters that replace the default ones, by action. */
  shortcuts: Record<string, string>;
};

export function defaults(): Settings {
  const spoken = [...new Set((navigator.languages ?? []).map((l) => baseCode(normalizeCode(l) ?? "en")))];
  const languages = [...new Set([...spoken, "en", "es", "de", "fr"])].slice(0, 4);
  return {
    languages,
    targets: {},
    engines: [
      { id: "gemini", mode: "live" },
      { id: "deepl", mode: "live" },
      { id: "google", mode: "live" },
      { id: "device", mode: "live" },
      // The free Cohere key allows 1,000 calls a month, too few to run while typing.
      { id: "cohere", mode: "ask" },
    ],
    keys: { gemini: "", deepl: "", cohere: "", google: "" },
    geminiModel: "gemini-3.5-flash-lite",
    geminiPlan: "free",
    cohereModel: "command-a-translate-08-2025",
    download: matchMedia("(pointer: coarse)").matches ? "ask" : "auto",
    tone: "auto",
    instructions: "",
    glossary: "",
    notesLanguage: languages[0],
    enter: "copy",
    afterCopy: "keep",
    startWith: "nothing",
    others: true,
    history: true,
    theme: "light",
    size: "medium",
    focus: true,
    voiceSpeed: 1,
    shortcuts: {},
  };
}

const STORE = "verso.settings";

function load(): Settings {
  const base = defaults();
  try {
    return complete(JSON.parse(localStorage.getItem(STORE) ?? "{}"), base);
  } catch {
    return base;
  }
}

/** Saved settings over the defaults, so settings added in a later version get a value. */
function complete(saved: Partial<Settings>, base: Settings): Settings {
  const engines = (saved.engines ?? []).filter((e) => base.engines.some((b) => b.id === e.id));
  return {
    ...base,
    ...saved,
    keys: { ...base.keys, ...saved.keys },
    // Before light was the default, everybody had "system" here without choosing it.
    theme: ["light", "dark", "auto"].includes(saved.theme ?? "") ? saved.theme! : base.theme,
    engines: [...engines, ...base.engines.filter((b) => !engines.some((e) => e.id === b.id))],
  };
}

export const [settings, setSettings] = createStore<Settings>(load());

createRoot(() => createEffect(() => localStorage.setItem(STORE, JSON.stringify(settings))));

// Another tab changed something.
window.addEventListener("storage", (e) => {
  if (e.key === STORE && e.newValue) setSettings(reconcile(complete(JSON.parse(e.newValue), defaults())));
});

/** A copy to keep, without the keys. */
export function exportSettings(): Omit<Settings, "keys"> {
  const { keys: _, ...rest } = structuredClone(unwrap(settings));
  return rest;
}

export function importSettings(saved: Partial<Settings>): void {
  setSettings(reconcile(complete({ ...saved, keys: { ...settings.keys } }, defaults())));
}

export function resetSettings(): void {
  setSettings(reconcile(defaults()));
}

const system = matchMedia("(prefers-color-scheme: dark)");
const [night, setNight] = createSignal(system.matches);
system.addEventListener("change", (e) => setNight(e.matches));
/** Whether the page is dark right now. */
export const isDark = () => settings.theme === "dark" || (settings.theme === "auto" && night());

export const glossary = (): [string, string][] =>
  settings.glossary.split("\n").flatMap((line) => {
    const [a, b] = line.split(/\s*(?:=|→|->)\s*/);
    return a?.trim() && b?.trim() ? [[a.trim(), b.trim()] as [string, string]] : [];
  });
