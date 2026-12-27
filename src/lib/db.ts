import { createSignal } from "solid-js";

/** A translation worth keeping. */
export type Entry = {
  id: string;
  at: number;
  source: string;
  text: string;
  from: string;
  to: string;
  engine: string;
  saved: boolean;
};

const NAME = "verso";
const STORE = "entries";

let opening: Promise<IDBDatabase> | undefined;
function open(): Promise<IDBDatabase> {
  opening ??= new Promise((resolve, reject) => {
    const request = indexedDB.open(NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: "id" }).createIndex("at", "at");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return opening;
}

async function run<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T> | void): Promise<T> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(STORE, mode);
    const request = work(transaction.objectStore(STORE));
    transaction.oncomplete = () => resolve(request?.result as T);
    transaction.onerror = () => reject(transaction.error);
  });
}

/** Goes up with every change, so lists know when to read again. */
export const [revision, setRevision] = createSignal(0);
const changed = () => setRevision((n) => n + 1);

export async function putEntry(entry: Entry): Promise<void> {
  await run("readwrite", (s) => s.put(entry));
  changed();
}

export const getEntry = (id: string) => run<Entry | undefined>("readonly", (s) => s.get(id));

export async function deleteEntry(id: string): Promise<void> {
  await run("readwrite", (s) => s.delete(id));
  changed();
}

/** Newest first. */
export async function listEntries(): Promise<Entry[]> {
  const all = await run<Entry[]>("readonly", (s) => s.index("at").getAll());
  return all.reverse();
}

/** Forgets the history. Saved translations stay unless asked. */
export async function clearEntries(alsoSaved: boolean): Promise<void> {
  const gone = (await listEntries()).filter((e) => alsoSaved || !e.saved);
  await run("readwrite", (s) => gone.forEach((e) => s.delete(e.id)));
  changed();
}

export async function importEntries(entries: Entry[]): Promise<number> {
  const valid = entries.filter(
    (e) => e && typeof e.id === "string" && typeof e.source === "string" && typeof e.text === "string",
  );
  await run("readwrite", (s) =>
    valid.forEach((e) => s.put({ ...e, at: Number(e.at) || Date.now(), saved: !!e.saved })),
  );
  changed();
  return valid.length;
}

const plain = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

export function searchEntries(entries: Entry[], query: string): Entry[] {
  const wanted = plain(query.trim()).split(/\s+/).filter(Boolean);
  if (!wanted.length) return entries;
  return entries.filter((e) => {
    const all = plain(`${e.source}\n${e.text}`);
    return wanted.every((w) => all.includes(w));
  });
}

/** For spreadsheets and flashcard apps such as Anki. */
export const toCsv = (entries: Entry[]) =>
  [
    ["source", "translation", "from", "to", "date"],
    ...entries.map((e) => [e.source, e.text, e.from, e.to, new Date(e.at).toISOString()]),
  ]
    .map((row) => row.map((cell) => `"${cell.replaceAll('"', '""')}"`).join(","))
    .join("\n");
