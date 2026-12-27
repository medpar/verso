import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { objectsIn } from "../src/lib/prompts";
import { geminiGenerate } from "../src/lib/engines/gemini";
import { cohereGenerate } from "../src/lib/engines/cohere";
import { googleRests, googleTranslate } from "../src/lib/engines/google";
import { translationInstructions } from "../src/lib/engines/prompt";
import { assist, canAssist, online, usable } from "../src/lib/engines";
import { setSettings } from "../src/lib/settings";
import * as deepl from "../api/deepl";

const store = new Map<string, string>();
beforeEach(() => {
  store.clear();
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => store.set(k, v),
  });
});
afterEach(() => vi.unstubAllGlobals());

const stream = (...events: object[]) => new Response(events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join(""));

test("Gemini's answer arrives piece by piece", async () => {
  const fetch = vi.fn(async () =>
    stream(
      { event_type: "step.delta", delta: { type: "text", text: "Hel" } },
      { event_type: "step.delta", delta: { type: "text", text: "lo" } },
    ),
  );
  vi.stubGlobal("fetch", fetch);
  const seen: string[] = [];
  const text = await geminiGenerate(
    { system: "", input: "Hola" },
    { key: "k", model: "m" },
    { onPartial: (t) => seen.push(t) },
  );
  expect(text).toBe("Hello");
  expect(seen).toEqual(["Hel", "Hello"]);
  const [, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
  // With this header browsers refuse to send the request.
  expect(Object.keys(init.headers!)).not.toContain("Api-Revision");
  expect(JSON.parse(init.body as string).store).toBe(false);
});

test("a rejected key says so", async () => {
  vi.stubGlobal("fetch", async () => new Response('{"error":{"message":"API key not valid"}}', { status: 400 }));
  await expect(geminiGenerate({ system: "", input: "x" }, { key: "k", model: "m" })).rejects.toMatchObject({
    kind: "key",
  });
});

test("Cohere's stream", async () => {
  vi.stubGlobal("fetch", async () =>
    stream({ type: "message-start" }, { type: "content-delta", delta: { message: { content: { text: "Hallo" } } } }),
  );
  expect(await cohereGenerate({ system: "", input: "x" }, { key: "k", model: "m" })).toBe("Hallo");
});

test("Google is left alone after it refuses", async () => {
  vi.stubGlobal("navigator", { onLine: true });
  const fetch = vi.fn(async () => {
    throw new TypeError("Failed to fetch");
  });
  vi.stubGlobal("fetch", fetch);
  await expect(googleTranslate("hola", "es", "en", "")).rejects.toMatchObject({ kind: "limit" });
  await expect(googleTranslate("hola", "es", "en", "")).rejects.toMatchObject({ kind: "limit" });
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(googleRests()).toMatch(/Google is limiting/);
});

test("only the glossary terms in the text reach the prompt", () => {
  const prompt = translationInstructions({
    text: "La empresa crece",
    from: "es",
    to: "en",
    tone: "formal",
    glossary: [
      ["empresa", "company"],
      ["equipo", "team"],
    ],
  });
  expect(prompt).toContain("empresa → company");
  expect(prompt).not.toContain("equipo");
  expect(prompt).toContain("formal register");
});

test("complete objects are read from half an answer", () => {
  const half = '{"options":[{"text":"a \\"b\\" }","note":""},{"text":"c"},{"text":"d';
  expect(objectsIn(half)).toEqual([{ text: 'a "b" }', note: "" }, { text: "c" }]);
});

const KEY = "12345678-1234-1234-1234-123456789abc:fx";
const call = (path: string, headers: Record<string, string> = {}) =>
  deepl.POST(
    new Request(`https://verso.test/api/deepl?path=${encodeURIComponent(path)}`, {
      method: "POST",
      headers: { "x-deepl-key": KEY, ...headers },
      body: "{}",
    }),
  );

test("the DeepL proxy only passes on what it should", async () => {
  const fetch = vi.fn(async () => Response.json({ ok: true }));
  vi.stubGlobal("fetch", fetch);
  expect((await call("/v2/translate")).status).toBe(200);
  expect((fetch.mock.calls[0] as unknown as [string])[0]).toBe("https://api-free.deepl.com/v2/translate");
  expect((await call("/v2/glossaries")).status).toBe(404);
  expect((await call("/v2/translate/../../x")).status).toBe(404);
  expect((await call("/v2/translate", { "sec-fetch-site": "cross-site" })).status).toBe(403);
  expect((await call("/v2/translate", { "x-deepl-key": "" })).status).toBe(401);
  expect(fetch).toHaveBeenCalledTimes(1);
});

test("an engine that is off gets nothing, even with its key saved", async () => {
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  setSettings("keys", { gemini: "k", cohere: "k", deepl: "k", google: "" });
  expect([canAssist(), online()]).toEqual([true, true]);
  setSettings("engines", (e) => e.id !== "device", "mode", "off");
  expect([canAssist(), online(), usable("es", "en")]).toEqual([false, false, []]);
  await expect(assist({ system: "", input: "banco" })).rejects.toThrow("Set it up");
  expect(fetch).not.toHaveBeenCalled();
});
