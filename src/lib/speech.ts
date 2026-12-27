import { createSignal } from "solid-js";
import { transcribe } from "./assist";
import { turnedOn } from "./engines";
import { baseCode, bcp47 } from "./languages";
import { settings } from "./settings";
import type { Range } from "./text";

/** What is being read aloud, and which word it is at. */
export const [speaking, setSpeaking] = createSignal<{ what: "source" | "result"; word?: Range }>();

/** Voices load late in some browsers. */
let voices: SpeechSynthesisVoice[] = [];
const readVoices = () => (voices = globalThis.speechSynthesis?.getVoices() ?? []);
readVoices();
globalThis.speechSynthesis?.addEventListener?.("voiceschanged", readVoices);

/** Novelty voices that macOS lists next to the real ones. */
const JOKES =
  /\b(albert|bad news|bahh|bells|boing|bubbles|cellos|good news|jester|organ|superstar|trinoids|whisper|wobble|zarvox|fred|junior|kathy|ralph|eddy|flo|grandma|grandpa|reed|rocko|sandy|shelley)\b/i;

function voiceFor(code: string): SpeechSynthesisVoice | undefined {
  const wanted = bcp47(code).toLowerCase();
  const score = (v: SpeechSynthesisVoice) => {
    const lang = v.lang.replace("_", "-").toLowerCase();
    if (baseCode(lang) !== baseCode(wanted)) return -1;
    const home = lang === wanted || lang === `${wanted}-${wanted}` || lang === "en-us";
    return (
      1 +
      (home ? 2 : 0) +
      (/premium|natural|neural|online/i.test(v.name) ? 6 : 0) +
      (/enhanced|google/i.test(v.name) ? 4 : 0) -
      (JOKES.test(v.name) ? 3 : 0) +
      (v.default ? 1 : 0)
    );
  };
  return voices
    .map((v) => ({ v, s: score(v) }))
    .filter(({ s }) => s > 0)
    .sort((a, b) => b.s - a.s)[0]?.v;
}

let last = "";

/** Reads a text aloud; stops when it is already reading it. Asking again for the same text reads it slowly. */
export function speak(text: string, language: string, what: "source" | "result"): string | undefined {
  const synthesis = globalThis.speechSynthesis;
  if (!synthesis) return "This browser cannot read aloud.";
  const wasReading = speaking()?.what === what;
  synthesis.cancel();
  setSpeaking(undefined);
  if (wasReading) return;
  if (!voices.length) readVoices();
  const voice = voiceFor(language);
  if (!voice && voices.length) return "There is no voice for this language on this device.";

  const slow = last === text;
  last = slow ? "" : text;
  const utterance = new SpeechSynthesisUtterance(text);
  if (voice) utterance.voice = voice;
  utterance.lang = voice?.lang ?? bcp47(language);
  utterance.rate = settings.voiceSpeed * (slow ? 0.6 : 1);
  utterance.onboundary = (e) => {
    if (e.name !== "word") return;
    const length = e.charLength || /^\S+/.exec(text.slice(e.charIndex))?.[0].length || 0;
    setSpeaking({ what, word: { start: e.charIndex, end: e.charIndex + length } });
  };
  utterance.onend = utterance.onerror = () => setSpeaking((s) => (s?.what === what ? undefined : s));
  setSpeaking({ what });
  synthesis.speak(utterance);
}

export function stopSpeaking(): void {
  globalThis.speechSynthesis?.cancel();
  setSpeaking(undefined);
}

// ---- Dictation

export const [listening, setListening] = createSignal(false);
let finish: (() => void) | undefined;

type Recognition = EventTarget & {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  start(): void;
  stop(): void;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
};

/** Starts taking dictation, or ends it. `onText` gets everything said so far. */
export async function dictate(language: string, onText: (text: string) => void, onError: (message: string) => void) {
  if (listening()) return finish?.();
  try {
    if (turnedOn("gemini")) await record(onText, onError);
    else recognise(language, onText, onError);
  } catch {
    setListening(false);
    onError("Verso needs permission to use the microphone.");
  }
}

/** Records and lets Gemini write it down, in whatever language it is. */
async function record(onText: (text: string) => void, onError: (message: string) => void) {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  const recorder = new MediaRecorder(stream);
  const chunks: Blob[] = [];
  recorder.ondataavailable = (e) => chunks.push(e.data);
  recorder.onstop = async () => {
    stream.getTracks().forEach((t) => t.stop());
    setListening(false);
    try {
      const blob = new Blob(chunks, { type: recorder.mimeType });
      const text = await transcribe({ data: await toBase64(blob), mime_type: recorder.mimeType.split(";")[0] });
      if (text) onText(text);
      else onError("Verso did not hear anything.");
    } catch (e) {
      onError(e instanceof Error ? e.message : String(e));
    }
  };
  finish = () => recorder.state !== "inactive" && recorder.stop();
  recorder.start();
  setListening(true);
}

function recognise(language: string, onText: (text: string) => void, onError: (message: string) => void) {
  const Type = (globalThis as unknown as Record<string, new () => Recognition>).webkitSpeechRecognition;
  if (!Type) return onError("Dictation needs a Gemini key in this browser. Add one in settings.");
  const recognition = new Type();
  recognition.lang = bcp47(language);
  recognition.interimResults = true;
  recognition.continuous = true;
  recognition.onresult = ({ results }) => onText(Array.from(results, (r) => r[0].transcript).join(""));
  recognition.onerror = ({ error }) =>
    onError(
      error === "not-allowed"
        ? "Verso needs permission to use the microphone."
        : "Dictation does not work in this browser without a Gemini key. Add one in settings.",
    );
  recognition.onend = () => setListening(false);
  finish = () => recognition.stop();
  recognition.start();
  setListening(true);
}

export function toBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve((reader.result as string).split(",")[1]);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}
