import { getPreferenceValues } from "@raycast/api";
import type { EngineId } from "../../../src/lib/engines/types";
import { normalizeCode } from "../../../src/lib/languages";
import type { Person } from "../../../src/lib/prompts";

const values = getPreferenceValues<Preferences>();

const languages = [...new Set(values.languages.split(/[\s,;]+/).flatMap((code) => normalizeCode(code) ?? []))];
if (languages.length < 2) languages.push(...["es", "en"].filter((code) => !languages.includes(code)));

/** What the person chose for this extension. */
export const settings = {
  languages,
  pastes: values.primary === "paste",
  others: values.others,
  geminiModel: values.geminiModel,
  live: (["deepl", "gemini", "google"] as const).filter((id) => values[id]) as EngineId[],
  glossary: (values.glossary ?? "")
    .split(";")
    .map((pair) => pair.split("=").map((side) => side.trim()))
    .filter((pair): pair is [string, string] => pair.length === 2 && pair.every(Boolean)),
};

/** Notes and explanations come in the first language. */
export const person: Person = {
  tone: values.tone,
  instructions: values.instructions ?? "",
  notesLanguage: languages[0],
};
