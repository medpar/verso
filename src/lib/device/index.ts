import { createSignal } from "solid-js";
import { baseCode } from "../languages";
import { pairsFor, sourceCode, targetCode } from "./codes";
import PAIRS from "./pairs.json";
import type { WorkerReply, WorkerRequest } from "./worker";

type Wanted = WorkerRequest extends infer R ? (R extends { id: number } ? Omit<R, "id"> : never) : never;

let worker: Worker | undefined;
let nextId = 1;
const waiting = new Map<number, { resolve: (value: never) => void; reject: (e: Error) => void }>();

/** Languages being downloaded: how much of each has arrived, from 0 to 1. */
export const [downloads, setDownloads] = createSignal<Record<string, number>>({});
/** Directions that are on this device, as "es-en". */
export const [stored, setStored] = createSignal<{ pair: string; size: number }[]>([]);
export const [storedKnown, setStoredKnown] = createSignal(false);

function start(): Worker {
  worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
  worker.onmessage = ({ data }: MessageEvent<WorkerReply>) => {
    if ("progress" in data) {
      const { pair, loaded, total } = data.progress;
      setDownloads(({ [pair]: _, ...rest }) => (loaded >= total ? rest : { ...rest, [pair]: loaded / total }));
      return;
    }
    const call = waiting.get(data.id);
    waiting.delete(data.id);
    if ("error" in data) call?.reject(new Error(data.error));
    else call?.resolve(data.ok as never);
  };
  worker.onerror = () => stop("The on-device engine stopped.");
  return worker;
}

function stop(reason: string) {
  worker?.terminate();
  worker = undefined;
  setDownloads({});
  for (const { reject } of waiting.values()) reject(new Error(reason));
  waiting.clear();
}

function ask<T>(message: Wanted): Promise<T> {
  const id = nextId++;
  return new Promise<T>((resolve, reject) => {
    waiting.set(id, { resolve, reject });
    (worker ?? start()).postMessage({ ...message, id });
  });
}

// The engine holds a few hundred megabytes. Give them back when the tab has been out of sight for five minutes.
let sleep: ReturnType<typeof setTimeout>;
document.addEventListener("visibilitychange", () => {
  clearTimeout(sleep);
  if (document.hidden) sleep = setTimeout(() => !waiting.size && stop("Asleep"), 5 * 60_000);
});

export const detectLanguage = (text: string, mine: string[]) =>
  ask<string | undefined>({ do: "detect", text, mine: [...mine] });

/** Null when a newer live request took over. */
export const deviceTranslate = (texts: string[], from: string, to: string, live = false) =>
  ask<string[] | null>({ do: "translate", texts, from, to, live });

const onTheWay = new Map<string, Promise<void>>();

/** Asking again while it is on its way waits for the same download. */
export function deviceDownload(from: string, to: string): Promise<void> {
  const key = `${from} ${to}`;
  const now = onTheWay.get(key);
  if (now) return now;
  // The browser may clear storage when the disk is full unless asked to keep it.
  navigator.storage?.persist?.().catch(() => undefined);
  const next = ask({ do: "download", from, to })
    .then(refreshStored)
    .finally(() => onTheWay.delete(key));
  onTheWay.set(key, next);
  return next;
}

export async function deviceRemove(pair: string): Promise<void> {
  await ask({ do: "remove", pair });
  await refreshStored();
}

export async function refreshStored(): Promise<void> {
  setStored(await ask<{ pair: string; size: number }[]>({ do: "stored" }));
  setStoredKnown(true);
}

export const deviceSupports = (from: string, to: string) =>
  baseCode(from) !== baseCode(to) &&
  (baseCode(from) === "en" || PAIRS.from.includes(sourceCode(from))) &&
  (baseCode(to) === "en" || PAIRS.to.includes(targetCode(to)));

export const deviceReady = (from: string, to: string) =>
  deviceSupports(from, to) && pairsFor(from, to).every((pair) => stored().some((s) => s.pair === pair));

/** How far the download for a direction is, from 0 to 1, or undefined when none is running. */
export function deviceProgress(from: string, to: string): number | undefined {
  const running = pairsFor(from, to).filter((pair) => downloads()[pair] !== undefined);
  if (!running.length) return undefined;
  const pairs = pairsFor(from, to).filter((pair) => !stored().some((s) => s.pair === pair));
  return pairs.reduce((sum, pair) => sum + (downloads()[pair] ?? 0), 0) / pairs.length;
}
