import { createEffect, createMemo, For, lazy, onCleanup, onMount, Show, Suspense } from "solid-js";
import { ENGINE_NAMES } from "../lib/engines";
import { languageName, normalizeCode, shortName } from "../lib/languages";
import { isDark, settings } from "../lib/settings";
import { listening } from "../lib/speech";
import { isUrl, wordCount } from "../lib/text";
import { outdated } from "../lib/updates";
import {
  chooseTarget,
  downloading,
  from,
  fromChoice,
  chooseSource,
  crossed,
  load,
  notice,
  result,
  source,
  targets,
  to,
  type as typeText,
  uncross,
  warmUp,
  working,
} from "../lib/translator";
import { action, go, home, keyLabel, onKey, swapNow, type ActionId } from "./actions";
import { Chooser } from "./Chooser";
import { Editor } from "./Editor";
import { Output } from "./Output";
import { seconds } from "./panels";
import {
  chooser,
  editor,
  file,
  flash,
  isMac,
  openFile,
  panel,
  setChooser,
  setPanel,
  stopTyping,
  typing,
  view,
} from "./state";

const History = lazy(() => import("./History").then((m) => ({ default: m.History })));
const Settings = lazy(() => import("./Settings").then((m) => ({ default: m.Settings })));
const FileView = lazy(() => import("./FileView").then((m) => ({ default: m.FileView })));

function SourceLanguage() {
  return (
    <>
      <button class="on" onClick={() => setChooser("from")} title="Set the language of your text">
        {languageName(from())}
      </button>
      <Show when={fromChoice()}>
        <button onClick={() => chooseSource(undefined)}>Detect</button>
      </Show>
    </>
  );
}

function TargetLanguages() {
  return (
    <>
      <For each={targets()}>
        {(code, i) => (
          <button aria-pressed={code === to()} classList={{ on: code === to() }} onClick={() => chooseTarget(code)}>
            {shortName(code)}
            <kbd class="hint">{i() + 1}</kbd>
          </button>
        )}
      </For>
      <button onClick={() => setChooser("to")}>Other</button>
    </>
  );
}

function Header() {
  return (
    <header class="columns" classList={{ crossed: crossed() }}>
      <div class="words">
        <Show when={crossed()} fallback={<SourceLanguage />}>
          <TargetLanguages />
        </Show>
        <button class="swap" onClick={() => swapNow()} aria-label="Swap languages" title="Swap languages">
          <svg viewBox="0 0 24 12" width="24" height="12" aria-hidden="true">
            <path d="M1 6h21M17 1l5 5-5 5" />
          </svg>
        </button>
      </div>
      <div class="words">
        <Show when={crossed()} fallback={<TargetLanguages />}>
          <SourceLanguage />
        </Show>
        <span class="end words">
          <button onClick={() => go("history")}>History</button>
          <button onClick={() => go("settings")}>Settings</button>
        </span>
      </div>
    </header>
  );
}

/** The title of a page that is not the translator, and the way back. */
function PageHeader() {
  return (
    <header class="columns">
      <div class="words">
        <h1>{view() === "history" ? "History" : "Settings"}</h1>
      </div>
      <div class="words">
        <button class="end" onClick={home}>
          Close <kbd>Esc</kbd>
        </button>
      </div>
    </header>
  );
}

const FOOT: ActionId[] = ["copy", "listen", "rewrite", "save", "ask"];

function Footer() {
  const words = createMemo(() => wordCount(source()));
  const page = () => source().trim() && isUrl(source());
  return (
    <footer class="columns">
      <div class="words status" role="status">
        <Show
          when={flash()}
          fallback={
            <Show
              when={result() && notice()}
              fallback={
                <>
                  <Show when={outdated() && !source()}>
                    <button onClick={() => location.reload()}>Load the new version</button>
                  </Show>
                  <Show when={listening()}>
                    <span class="live">Listening</span>
                  </Show>
                  <Show when={words()}>
                    <span>
                      {words()} {words() === 1 ? "word" : "words"}
                    </span>
                  </Show>
                  <Show when={result() && !working()}>
                    <button onClick={() => action("compare").run()} title="Compare engines">
                      {ENGINE_NAMES[result()!.engine]} {seconds(result()!.ms)}
                    </button>
                  </Show>
                  <Show when={result() && downloading() !== undefined}>
                    <span>Getting the on-device engine, {downloading()}%</span>
                  </Show>
                </>
              }
            >
              {(n) => (
                <span>
                  {n().text}
                  <Show when={n().action}>{(a) => <button onClick={() => a().run()}>{a().label}</button>}</Show>
                </span>
              )}
            </Show>
          }
        >
          {(text) => <span class="flash">{text()}</span>}
        </Show>
      </div>
      <div class="words one-line">
        <Show when={page()}>
          <a href={translatedPage()} target="_blank" rel="noreferrer">
            Open this page in {shortName(to())}
          </a>
        </Show>
        <Show when={result() && !page()}>
          <div class="words acts">
            <For each={FOOT}>
              {(id) => (
                <button onClick={() => action(id).run()}>
                  <kbd>{keyLabel(action(id), true)}</kbd>
                  {action(id).label()}
                </button>
              )}
            </For>
          </div>
        </Show>
        <button class="end" onClick={() => setChooser("actions")}>
          <kbd>{isMac ? "⌘K" : "Ctrl K"}</kbd>
          More
        </button>
      </div>
    </footer>
  );
}

const translatedPage = () => {
  const url = source()
    .trim()
    .replace(/^(?!https?:)/i, "https://");
  return `https://translate.google.com/translate?${new URLSearchParams({ sl: "auto", tl: to(), u: url })}`;
};

/** `/#q=…&from=…&to=…`, from a link, a bookmarklet or the system's share menu. */
function openLink(): boolean {
  const query = new URLSearchParams(location.hash.length > 1 ? location.hash.slice(1) : location.search);
  const text = query.get("q") ?? query.get("text") ?? "";
  if (!text) return false;
  history.replaceState(null, "", "/");
  uncross();
  editor.set(text);
  load(text, normalizeCode(query.get("from") ?? undefined), normalizeCode(query.get("to") ?? undefined));
  return true;
}

export function App() {
  createEffect(() => {
    const root = document.documentElement;
    paint(isDark() ? "dark" : "light");
    root.dataset.size = settings.size;
  });
  createEffect(() => {
    document.documentElement.toggleAttribute("data-long", Math.max(source().length, result()?.text.length ?? 0) > 420);
  });

  onMount(async () => {
    void warmUp();
    if (!openLink() && settings.startWith === "clipboard") {
      const text = await navigator.clipboard.readText().catch(() => "");
      if (text.trim() && !source()) {
        editor.set(text);
        void typeText(text, true);
      }
    }
  });

  const paste = (e: ClipboardEvent) => {
    if (e.defaultPrevented || view() !== "translate" || chooser()) return;
    if (e.target instanceof HTMLElement && (e.target.isContentEditable || e.target instanceof HTMLInputElement)) return;
    const [first] = e.clipboardData?.files ?? [];
    const text = e.clipboardData?.getData("text/plain");
    e.preventDefault();
    if (first && !text) return openFile(first);
    if (!text) return;
    setPanel(undefined);
    editor.set(text);
    void typeText(text, true);
    editor.focus();
  };
  const drop = (e: DragEvent) => {
    const [first] = e.dataTransfer?.files ?? [];
    if (!first) return;
    e.preventDefault();
    openFile(first);
  };
  const allow = (e: DragEvent) => e.dataTransfer?.types.includes("Files") && e.preventDefault();
  /** Holding the modifier shows the numbers of the languages. */
  const hint = (e: KeyboardEvent) =>
    document.documentElement.toggleAttribute(
      "data-hints",
      e.type === "keydown" && e.key === (isMac ? "Control" : "Alt"),
    );
  const blur = () => document.documentElement.removeAttribute("data-hints");

  const listeners: [string, (e: never) => unknown][] = [
    ["keydown", onKey],
    ["keydown", hint],
    ["keyup", hint],
    ["blur", blur],
    ["paste", paste],
    ["drop", drop],
    ["dragover", allow],
    ["pointermove", () => typing() && stopTyping()],
    ["hashchange", openLink],
  ];
  onMount(() => listeners.forEach(([name, run]) => window.addEventListener(name, run as EventListener)));
  onCleanup(() => listeners.forEach(([name, run]) => window.removeEventListener(name, run as EventListener)));

  return (
    <div class="app" classList={{ typing: typing(), choosing: !!chooser() }}>
      <Show when={view() === "translate"}>
        <Header />
        <main class="columns" classList={{ open: !!panel(), crossed: crossed() }}>
          <Editor />
          <Output />
        </main>
        <Footer />
      </Show>
      <Suspense>
        <Show when={view() === "history" || view() === "settings"}>
          <PageHeader />
          <Show when={view() === "history"} fallback={<Settings />}>
            <History />
          </Show>
          <Show when={flash()}>
            <p class="flash floating" role="status">
              {flash()}
            </p>
          </Show>
        </Show>
        <Show when={view() === "file" && file()} keyed>
          {(f) => <FileView file={f} />}
        </Show>
      </Suspense>
      <Show when={chooser()} keyed>
        <Chooser />
      </Show>
    </div>
  );
}
