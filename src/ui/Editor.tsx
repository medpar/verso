import { createEffect, createSignal, on, onCleanup, onMount, Show } from "solid-js";
import { baseCode, bcp47, direction } from "../lib/languages";
import { settings } from "../lib/settings";
import { speaking } from "../lib/speech";
import { sentences } from "../lib/text";
import { from, source, type as typeText } from "../lib/translator";
import { bringBack, copy, crossOver } from "./actions";
import { domRange, mark } from "./highlight";
import { editor, keepTyping, openFile, setPanel, stopTyping, typing } from "./state";

const PLACEHOLDERS: Record<string, string> = {
  en: "Type, paste or drop a file",
  es: "Escribe, pega o suelta un archivo",
  de: "Tippen, einfügen oder Datei ablegen",
  fr: "Écrivez, collez ou déposez un fichier",
  it: "Scrivi, incolla o trascina un file",
  pt: "Digite, cole ou solte um arquivo",
};
export const placeholder = (code: string) => PLACEHOLDERS[baseCode(code)] ?? PLACEHOLDERS.en;

const touch = matchMedia("(pointer: coarse)").matches;

/** Which sentence the caret is in, so the translation can bring out the same one. */
export const [sentenceAt, setSentenceAt] = createSignal<{ index: number; count: number }>();

export function Editor() {
  let box!: HTMLDivElement;
  let caret!: HTMLDivElement;
  let whole = false;
  const [focused, setFocused] = createSignal(false);
  const [placed, setPlaced] = createSignal(false);

  /** Browsers end the text with an extra line break so the caret can sit on the last, empty line. */
  const read = () => {
    let text = "";
    const walk = (node: Node) => {
      if (node instanceof Text) text += node.data;
      else if (node.nodeName === "BR") text += "\n";
      else node.childNodes.forEach(walk);
    };
    walk(box);
    return text.replace(/\n$/, "").replaceAll("\u00a0", " ");
  };

  const write = (text: string) => {
    box.textContent = text.endsWith("\n") ? `${text}\n` : text;
    const selection = getSelection();
    if (document.activeElement === box && selection) {
      // Inside the text, because a position next to it has no place on the page.
      if (box.firstChild) selection.collapse(box.firstChild, text.length);
      else selection.collapse(box, 0);
    }
    place();
  };

  /** Our own caret: wider than the system's and gliding from letter to letter. */
  const place = () => {
    const selection = getSelection();
    const inside = selection?.isCollapsed && selection.anchorNode && box.contains(selection.anchorNode);
    if (touch || !focused() || !inside) return setPlaced(false);
    const home = box.getBoundingClientRect();
    const style = getComputedStyle(box);
    const line = parseFloat(style.lineHeight);
    const height = parseFloat(style.fontSize) * 1.2;
    let x: number;
    let middle: number;
    if (!source()) {
      x = style.direction === "rtl" ? home.width : 0;
      middle = line / 2;
    } else {
      const rect = selection.getRangeAt(0).getClientRects()[0];
      // Some positions, such as an empty line, have no rectangle; the system's caret takes over there.
      if (!rect?.height) return setPlaced(false);
      x = rect.left - home.left;
      middle = rect.top + rect.height / 2 - home.top;
    }
    caret.style.transform = `translate(${x - 1}px, ${middle - height / 2}px)`;
    caret.style.height = `${height}px`;
    // Restart the blinking, so it stays solid while it moves.
    caret.getAnimations().forEach((a) => {
      if (a instanceof CSSAnimation) a.currentTime = 0;
    });
    setPlaced(true);
  };

  /** While typing, only the sentence at hand keeps its ink. */
  const focus = () => {
    const node = box.firstChild;
    const text = source();
    const selection = getSelection();
    if (!settings.focus || !typing() || !(node instanceof Text) || box.childNodes.length > 1 || text.length > 6000) {
      mark("dim-source", []);
      return setSentenceAt(undefined);
    }
    const all = sentences(text, from());
    const at = selection?.anchorNode === node ? selection.anchorOffset : text.length;
    let index = all.findIndex((s) => at < s.end);
    if (index < 0) index = all.length - 1;
    mark("dim-source", all.length > 1 ? all.filter((_, i) => i !== index).map((s) => domRange([node], s)) : []);
    setSentenceAt({ index, count: all.length });
  };

  const onInput = () => {
    const text = read();
    if (!text) box.textContent = "";
    setPanel(undefined);
    keepTyping();
    void typeText(text, whole);
    whole = false;
    place();
    focus();
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.isComposing) return;
    const send = e.key === "Enter" && !e.shiftKey && !e.altKey && !touch;
    if (send && (settings.enter === "copy" || e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      stopTyping();
      void copy();
    } else if (e.key === "Tab" && !e.shiftKey && !e.ctrlKey && !e.altKey && !e.metaKey) {
      e.preventDefault();
      stopTyping();
      void crossOver();
    } else if (e.key === "ArrowUp" && !source()) {
      if (bringBack()) e.preventDefault();
    }
  };

  onMount(() => {
    editor.focus = () => box.focus({ preventScroll: true });
    editor.set = (text) => {
      if (read() !== text) write(text);
    };
    // Firefox before 136 has no plain-text mode; the paste handler below covers it.
    if (box.contentEditable !== "plaintext-only") box.contentEditable = "true";
    document.addEventListener("selectionchange", place);
    const resized = new ResizeObserver(place);
    resized.observe(box);
    onCleanup(() => {
      document.removeEventListener("selectionchange", place);
      resized.disconnect();
    });
    if (source()) write(source());
    if (!touch) box.focus();
    void document.fonts?.ready.then(place);
  });

  createEffect(on([typing, source, () => settings.focus], focus));
  createEffect(() => {
    const now = speaking();
    const node = box.firstChild;
    mark("said-source", now?.what === "source" && now.word && node instanceof Text ? [domRange([node], now.word)] : []);
  });

  return (
    <div class="pane">
      <div
        ref={box}
        class="text"
        contentEditable="plaintext-only"
        role="textbox"
        aria-multiline="true"
        aria-label="Text to translate"
        spellcheck={source().length < 5000}
        autocapitalize="sentences"
        lang={bcp47(from())}
        dir={source() ? direction(from()) : undefined}
        data-placeholder={source() ? undefined : placeholder(from())}
        data-native-caret={placed() ? undefined : ""}
        onBeforeInput={(e) => (whole = /^insertFrom(Paste|Drop)|^insertReplacement/.test(e.inputType))}
        onInput={onInput}
        onKeyDown={onKeyDown}
        onFocus={() => {
          setFocused(true);
          place();
        }}
        onBlur={() => {
          setFocused(false);
          stopTyping();
          place();
        }}
        onPaste={(e) => {
          const [first] = e.clipboardData?.files ?? [];
          const text = e.clipboardData?.getData("text/plain");
          if (first && !text) {
            e.preventDefault();
            openFile(first);
          } else if (text && box.contentEditable !== "plaintext-only") {
            e.preventDefault();
            whole = true;
            document.execCommand("insertText", false, text);
          }
        }}
      />
      <Show when={!touch}>
        <div ref={caret} class="caret" classList={{ shown: placed() }} aria-hidden="true" />
      </Show>
    </div>
  );
}
