/// <reference lib="webworker" />
import start from "virtual:bergamot";
import wasmUrl from "@browsermt/bergamot-translator/worker/bergamot-translator-worker.wasm?url";
import { sentences } from "../text";
import { pairsFor } from "./codes";
import { detect } from "./detect";
import MODELS from "./models.json";

/**
 * Everything heavy that runs on this device: language detection and Mozilla's translation engine (the one in Firefox).
 * Off the main thread, so typing never waits.
 */
export type WorkerRequest =
  | { id: number; do: "detect"; text: string; mine: string[] }
  | { id: number; do: "translate"; texts: string[]; from: string; to: string; live: boolean }
  | { id: number; do: "download"; from: string; to: string }
  | { id: number; do: "stored" }
  | { id: number; do: "remove"; pair: string };

export type WorkerReply =
  | { id: number; ok: unknown }
  | { id: number; error: string }
  | { progress: { pair: string; loaded: number; total: number } };

/** Where a file is, how big its download is and, for the model itself, the hash of what is inside. */
type FileInfo = [path: string, size: number, sha256?: string];
const models = MODELS as unknown as Record<string, FileInfo[]>;

/** Mozilla's public model files, passed on by our own server because the bucket does not answer to other pages. */
const FILES = `${location.origin}/models/`;
const CACHE = "verso-models";
const MAX_LOADED = 4;

const send = (message: WorkerReply) => postMessage(message);

addEventListener("message", async ({ data }: MessageEvent<WorkerRequest>) => {
  try {
    send({ id: data.id, ok: await handle(data) });
  } catch (e) {
    send({ id: data.id, error: e instanceof Error ? e.message : String(e) });
  }
});

function handle(m: WorkerRequest): unknown {
  switch (m.do) {
    case "detect":
      return detect(m.text, m.mine);
    case "translate":
      return translate(m.texts, m.from, m.to, m.live);
    case "download":
      return Promise.all(route(m.from, m.to).map(download)).then(() => true);
    case "stored":
      return stored();
    case "remove":
      return remove(m.pair);
  }
}

// ---- Files

/** The models needed for a direction: one, or two through English. Throws when there is none. */
function route(from: string, to: string): string[] {
  const steps = pairsFor(from, to);
  if (!steps.every((pair) => models[pair])) throw new Error("There is no on-device model for this language.");
  return steps;
}

const sizeOf = (pair: string) => models[pair].reduce((sum, [, size]) => sum + size, 0);

async function stored(): Promise<{ pair: string; size: number }[]> {
  const cache = await caches.open(CACHE);
  const have = new Set((await cache.keys()).map((r) => r.url));
  return Object.keys(models)
    .filter((pair) => models[pair].every(([path]) => have.has(FILES + path)))
    .map((pair) => ({ pair, size: sizeOf(pair) }));
}

async function remove(pair: string): Promise<void> {
  loaded.get(pair)?.then((m) => m.delete());
  loaded.delete(pair);
  const cache = await caches.open(CACHE);
  for (const [path] of models[pair]) await cache.delete(FILES + path);
}

const downloads = new Map<string, Promise<void>>();

/** Fetches a model's files unless they are here already. */
function download(pair: string): Promise<void> {
  let running = downloads.get(pair);
  if (!running) {
    running = fetchModel(pair).finally(() => downloads.delete(pair));
    downloads.set(pair, running);
  }
  return running;
}

async function fetchModel(pair: string): Promise<void> {
  const cache = await caches.open(CACHE);
  const missing: FileInfo[] = [];
  for (const file of models[pair]) if (!(await cache.match(FILES + file[0]))) missing.push(file);
  if (!missing.length) return;

  const total = missing.reduce((sum, [, size]) => sum + size, 0);
  let done = 0;
  let told = 0;
  await Promise.all(
    missing.map(async ([path, , sha256]) => {
      const response = await fetch(FILES + path).catch(() => undefined);
      if (!response?.ok || !response.body) throw new Error("Could not download the language. Check your connection.");
      const counted = response.body.pipeThrough(
        new TransformStream<Uint8Array<ArrayBuffer>, Uint8Array<ArrayBuffer>>({
          transform(chunk, controller) {
            done += chunk.length;
            if (done - told > total / 100) {
              told = done;
              send({ progress: { pair, loaded: done, total } });
            }
            controller.enqueue(chunk);
          },
        }),
      );
      const bytes = await new Response(counted.pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
      if (sha256 && (await hashOf(bytes)) !== sha256) throw new Error("The language arrived damaged. Try again.");
      await cache.put(FILES + path, new Response(bytes));
    }),
  );
  send({ progress: { pair, loaded: total, total } });
}

async function hashOf(bytes: ArrayBuffer): Promise<string> {
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return Array.from(hash, (b) => b.toString(16).padStart(2, "0")).join("");
}

// ---- Engine

/* eslint-disable @typescript-eslint/no-explicit-any */
let engine: Promise<{ module: any; service: any }> | undefined;

/** Names the engine imports for its matrix kernels -> the ones built into it. */
const KERNELS = {
  int8_prepare_a: "int8PrepareAFallback",
  int8_prepare_b: "int8PrepareBFallback",
  int8_prepare_b_from_transposed: "int8PrepareBFromTransposedFallback",
  int8_prepare_b_from_quantized_transposed: "int8PrepareBFromQuantizedTransposedFallback",
  int8_prepare_bias: "int8PrepareBiasFallback",
  int8_multiply_and_add_bias: "int8MultiplyAndAddBiasFallback",
  int8_select_columns_of_b: "int8SelectColumnsOfBFallback",
};

function startEngine() {
  engine ??= new Promise((resolve, reject) => {
    const module: Record<string, any> = {
      instantiateWasm(info: WebAssembly.Imports, accept: (instance: WebAssembly.Instance) => void) {
        const kernels = Object.fromEntries(
          Object.entries(KERNELS).map(([name, inside]) => [name, (...args: unknown[]) => module.asm[inside](...args)]),
        );
        WebAssembly.instantiateStreaming(fetch(wasmUrl), { ...info, wasm_gemm: kernels })
          .then(({ instance }) => accept(instance))
          .catch(reject);
        return {};
      },
      onRuntimeInitialized: () => resolve({ module, service: new module.BlockingService({ cacheSize: 0 }) }),
    };
    start(module);
  });
  return engine;
}

const CONFIG = `beam-size: 1
normalize: 1.0
word-penalty: 0
cpu-threads: 0
gemm-precision: int8shiftAlphaAll
skip-cost: true
alignment: soft
quiet: true
quiet-translation: true
max-length-break: 128
mini-batch-words: 1024
workspace: 128
max-length-factor: 2.0
`;

const loaded = new Map<string, Promise<any>>();

/** A model ready to run. Keeps the last few in memory. */
function model(pair: string): Promise<any> {
  let found = loaded.get(pair);
  if (found) loaded.delete(pair);
  found ??= loadModel(pair);
  loaded.set(pair, found);
  found.catch(() => loaded.delete(pair));
  if (loaded.size > MAX_LOADED) {
    const [oldest, old] = loaded.entries().next().value!;
    loaded.delete(oldest);
    old.then((m) => m.delete());
  }
  return found;
}

async function loadModel(pair: string) {
  const { module } = await startEngine();
  await download(pair);
  const cache = await caches.open(CACHE);
  const [weights, shortlist, ...vocabularies] = await Promise.all(
    models[pair].map(async ([path], i) => {
      const bytes = new Int8Array(await (await cache.match(FILES + path))!.arrayBuffer());
      const memory = new module.AlignedMemory(bytes.byteLength, i === 0 ? 256 : 64);
      memory.getByteArrayView().set(bytes);
      return memory;
    }),
  );
  const list = new module.AlignedMemoryList();
  for (const vocabulary of vocabularies) list.push_back(vocabulary);
  return new module.TranslationModel(CONFIG, weights, shortlist, list, null);
}

/** Finished sentences by model, so typing at the end of a long text only costs the last sentence. */
const memory = new Map<string, Map<string, string>>();

const tagged = (text: string) => text.startsWith("<r1>");

let newestLive = 0;
const breathe = () => new Promise<void>((go) => setTimeout(go));

async function translate(texts: string[], from: string, to: string, live: boolean): Promise<string[] | null> {
  const turn = live ? ++newestLive : 0;
  const { module, service } = await startEngine();
  // Each text as pieces: sentences to translate, and the spaces and line breaks between them as they are.
  const pieces = texts.map((text) =>
    // Text with format tags goes through whole, so the engine can move the tags to the right words.
    (tagged(text) ? [{ start: 0, end: text.length }] : sentences(text, from)).flatMap(({ start, end }) => {
      const [, lead, core, trail] = /^(\s*)([\s\S]*?)(\s*)$/.exec(text.slice(start, end))!;
      return [lead, core, trail];
    }),
  );
  let current = pieces.map((list) => list.filter((_, i) => i % 3 === 1));

  for (const pair of route(from, to)) {
    const m = await model(pair);
    if (!memory.has(pair)) memory.set(pair, new Map());
    const known = memory.get(pair)!;
    if (known.size > 3000) known.clear();
    const todo = [...new Set(current.flat().filter((s) => /[\p{L}\p{N}]/u.test(s) && !known.has(s)))];
    for (let i = 0; i < todo.length; i += 4) {
      // Let a newer keystroke or a language detection through between groups of sentences.
      if (i) await breathe();
      if (live && turn !== newestLive) return null;
      const batch = todo.slice(i, i + 4);
      const input = new module.VectorString();
      const options = new module.VectorResponseOptions();
      for (const sentence of batch) {
        input.push_back(sentence.replace(/\s+/g, " "));
        options.push_back({ alignment: false, html: tagged(sentence), qualityScores: false });
      }
      const responses = service.translate(m, input, options);
      batch.forEach((sentence, j) => known.set(sentence, responses.get(j).getTranslatedText()));
      responses.delete();
      input.delete();
      options.delete();
    }
    current = current.map((list) => list.map((s) => known.get(s) ?? s));
  }
  return pieces.map((list, i) => list.map((piece, j) => (j % 3 === 1 ? current[i][(j - 1) / 3] : piece)).join(""));
}
