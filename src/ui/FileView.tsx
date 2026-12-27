import { createEffect, createMemo, createSignal, For, on, onCleanup, onMount, Show } from "solid-js";
import { detectLanguage, deviceSupports } from "../lib/device";
import { documentEngines, extensionOf, plainText, readDocument, translateSegments, type Doc } from "../lib/documents";
import { ENGINE_NAMES, isAbort, turnedOn, type EngineId } from "../lib/engines";
import { DEEPL_DOCUMENTS, deeplDocument } from "../lib/engines/deepl";
import { paint, readImage, toBlob, toCanvas, type Block } from "../lib/image";
import { bcp47, direction, languageName, sameLanguage, shortName } from "../lib/languages";
import { settings } from "../lib/settings";
import { targetFor } from "../lib/translator";
import { home } from "./actions";
import { download } from "./History";
import { flash, say } from "./state";

const isImage = (file: File) =>
  /^image\//.test(file.type) || /^(png|jpe?g|webp|gif|avif|heic)$/.test(extensionOf(file.name));

type Row = { source: string; text: string };

/** An image or a document: the original on the left, its translation on the right, and a file to take away. */
export function FileView(props: { file: File }) {
  // eslint-disable-next-line solid/reactivity -- another file mounts another view
  const file = props.file;
  const [from, setFrom] = createSignal<string>();
  const [to, setTo] = createSignal<string>();
  const [rows, setRows] = createSignal<Row[]>([]);
  const [engine, setEngine] = createSignal<EngineId>();
  const [step, setStep] = createSignal<string>();
  const [problem, setProblem] = createSignal<string>();
  const [ready, setReady] = createSignal<{ name: string; blob: Blob }>();
  let controller = new AbortController();
  onCleanup(() => controller.abort());

  const targets = createMemo(() => {
    const list = settings.languages.filter((l) => !from() || !sameLanguage(l, from()!));
    return to() && !list.includes(to()!) ? [to()!, ...list] : list;
  });
  const done = createMemo(() => rows().filter((r) => r.text).length);
  const translatedName = (extension = extensionOf(file.name)) =>
    `${file.name.replace(/\.[^.]+$/, "")} (${languageName(to()!)}).${extension}`;

  const start = (work: (signal: AbortSignal) => Promise<void>) => {
    controller.abort();
    controller = new AbortController();
    const { signal } = controller;
    setProblem(undefined);
    setReady(undefined);
    work(signal)
      .catch((e) => {
        if (!isAbort(e) && !signal.aborted) setProblem(e instanceof Error ? e.message : String(e));
      })
      .finally(() => !signal.aborted && setStep(undefined));
  };

  // ---- Documents

  const translateDocument = (target: string) =>
    start(async (signal) => {
      setStep("Opening");
      // Read again for every language, because translating changes it.
      const doc: Doc = await readDocument(file);
      if (signal.aborted) return;
      if (!doc.segments.length) throw new Error("There is no text in this file.");
      setRows(doc.segments.map((s) => ({ source: plainText(s), text: "" })));
      const source = from()!;
      const engines = documentEngines(source, target);
      if (!engines.length && deviceSupports(source, target)) engines.push("device");
      if (!engines.length)
        throw new Error(`None of your engines translates ${languageName(source)} into ${languageName(target)}.`);
      setStep("Translating");
      const left = new Set(doc.segments.keys());
      for (const [i, engine] of engines.entries()) {
        const places = [...left];
        setEngine(engine);
        try {
          await translateSegments(
            places.map((at) => doc.segments[at]),
            engine,
            { from: source, to: target },
            (done) =>
              setRows((old) => {
                const next = [...old];
                for (const at of done.map((d) => places[d])) {
                  left.delete(at);
                  next[at] = { source: old[at].source, text: plainText(doc.segments[at]) };
                }
                return next;
              }),
            signal,
          );
          break;
        } catch (e) {
          // The next engine goes on with what is left.
          if (isAbort(e) || signal.aborted || i === engines.length - 1) throw e;
          say(e instanceof Error ? e.message : String(e));
        }
      }
      if (signal.aborted) return;
      const blob = await doc.build();
      if (!signal.aborted) setReady({ name: translatedName(doc.extension), blob });
    });

  const canKeepLayout = () =>
    turnedOn("deepl") && DEEPL_DOCUMENTS.includes(extensionOf(file.name)) && file.size < 4_000_000;
  const keepLayout = () =>
    start(async (signal) => {
      const blob = await deeplDocument(
        file,
        { from: from(), to: to()!, tone: settings.tone },
        settings.keys.deepl,
        setStep,
        signal,
      );
      setEngine("deepl");
      setReady({ name: translatedName(), blob });
      download(translatedName(), blob);
    });

  // ---- Images

  const [picture, setPicture] = createSignal<HTMLCanvasElement>();
  const [painted, setPainted] = createSignal<HTMLCanvasElement>();
  const translateImage = (target: string) =>
    start(async (signal) => {
      setStep("Reading the picture");
      const canvas = picture() ?? (await toCanvas(file));
      setPicture(canvas);
      const blocks: Block[] = await readImage(canvas, target, setStep, signal);
      if (signal.aborted) return;
      if (!blocks.length) throw new Error("There is no text in this picture that Verso can read.");
      setEngine(turnedOn("gemini") ? "gemini" : "device");
      const result = paint(canvas, blocks);
      setPainted(result);
      setRows(blocks.map((b) => ({ source: b.text, text: b.translation })));
      setFrom(await detectLanguage(blocks.map((b) => b.text).join("\n"), settings.languages));
      setReady({ name: translatedName("png"), blob: await toBlob(result) });
    });

  onMount(() => {
    if (isImage(file)) return setTo(settings.languages[0]);
    void readDocument(file)
      .then(async (doc) => {
        const sample = doc.segments.slice(0, 40).map(plainText).join("\n");
        const source = (await detectLanguage(sample, settings.languages)) ?? settings.languages[0];
        setFrom(source);
        setTo(targetFor(source));
      })
      .catch((e) => setProblem(e instanceof Error ? e.message : String(e)));
  });
  createEffect(on(to, (target) => target && (isImage(file) ? translateImage(target) : translateDocument(target))));

  // ---- Taking it away

  const save = () => {
    const now = ready();
    if (now) download(now.name, now.blob);
  };
  const copyText = async () => {
    await navigator.clipboard.writeText(
      rows()
        .map((r) => r.text)
        .join("\n"),
    );
    say("Copied");
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.metaKey || e.ctrlKey || e.altKey || !ready()) return;
    if (e.key === "Enter" && !(e.target instanceof HTMLButtonElement)) save();
    else if (e.key === "c") void copyText();
  };
  onMount(() => window.addEventListener("keydown", onKeyDown));
  onCleanup(() => window.removeEventListener("keydown", onKeyDown));

  const showCanvas = (canvas: HTMLCanvasElement, label: string) => {
    canvas.setAttribute("role", "img");
    canvas.setAttribute("aria-label", label);
    return canvas;
  };

  return (
    <>
      <header class="columns">
        <div class="words">
          <h1 class="file-name">{file.name}</h1>
        </div>
        <div class="words">
          <For each={targets()}>
            {(code) => (
              <button aria-pressed={code === to()} classList={{ on: code === to() }} onClick={() => setTo(code)}>
                {shortName(code)}
              </button>
            )}
          </For>
          <button class="end" onClick={home}>
            Close <kbd>Esc</kbd>
          </button>
        </div>
      </header>

      <section class="file" aria-label={file.name}>
        <Show when={problem()}>
          <p class="aside" role="alert">
            {problem()}
          </p>
        </Show>
        <Show when={picture()}>
          <div class="columns pictures">
            {showCanvas(picture()!, "The original picture")}
            <Show when={painted()} keyed fallback={<div class="waiting" />}>
              {(canvas) => showCanvas(canvas, "The picture with its text translated")}
            </Show>
          </div>
        </Show>
        <ol>
          <For each={rows()}>
            {(row) => (
              <li class="columns">
                <p lang={from() && bcp47(from()!)} dir={from() ? direction(from()!) : undefined}>
                  {row.source}
                </p>
                <p lang={to() && bcp47(to()!)} dir={to() ? direction(to()!) : undefined}>
                  {row.text}
                </p>
              </li>
            )}
          </For>
        </ol>
      </section>

      <footer class="columns">
        <div class="words status" role="status">
          <Show
            when={flash()}
            fallback={
              <FileStatus step={step()} done={done()} total={rows().length} engine={engine()} image={isImage(file)} />
            }
          >
            {(text) => <span class="flash">{text()}</span>}
          </Show>
        </div>
        <div class="words">
          <Show when={ready()}>
            <button onClick={save}>
              <kbd>↵</kbd>Download
            </button>
            <button onClick={() => void copyText()}>
              <kbd>C</kbd>Copy the text
            </button>
          </Show>
          <Show when={canKeepLayout() && to() && !step()}>
            <button onClick={keepLayout} title="Counts as at least 50,000 characters of your DeepL quota">
              Keep the layout with DeepL
            </button>
          </Show>
        </div>
      </footer>
    </>
  );
}

function FileStatus(props: { step?: string; done: number; total: number; engine?: EngineId; image: boolean }) {
  return (
    <>
      <Show when={props.step}>
        <span>
          {props.step}
          {props.total && !props.image ? `, ${Math.round((props.done / props.total) * 100)}%` : "…"}
        </span>
      </Show>
      <Show when={!props.step && props.engine}>
        <span>
          {props.total} {props.image ? "text" : "paragraph"}
          {props.total === 1 ? "" : "s"}
        </span>
        <span>{ENGINE_NAMES[props.engine!]}</span>
      </Show>
    </>
  );
}
