import { LocalStorage } from "@raycast/api";
import type { Pair } from "../../../src/lib/prompts";

/** A translation that was copied or pasted. */
export type Entry = Pair & { text: string; at: number };

const NAME = "history";
const MOST = 300;

export const readHistory = async (): Promise<Entry[]> =>
  JSON.parse((await LocalStorage.getItem<string>(NAME)) ?? "[]") as Entry[];

const write = (entries: Entry[]) => LocalStorage.setItem(NAME, JSON.stringify(entries.slice(0, MOST)));
const same = (a: Entry, b: Pair & { text: string }) => a.source === b.source && a.text === b.text;

export async function remember({ source, from, to, text }: Pair & { text: string }): Promise<void> {
  const now = { source, from, to, text, at: Date.now() };
  await write([now, ...(await readHistory()).filter((e) => !same(e, now))]);
}

export const forget = async (entry: Entry) => write((await readHistory()).filter((e) => !same(e, entry)));
export const forgetAll = () => LocalStorage.removeItem(NAME);
