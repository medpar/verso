import { expect, test } from "vitest";
import { counterpart, differences, isUrl, overDraft, pieces, sentences, snap, splitText, words } from "../src/lib/text";

const cut = (text: string, r: { start: number; end: number }) => text.slice(r.start, r.end);

test("splitText loses nothing", () => {
  const text = "Uno dos tres. Cuatro cinco seis.\nSiete ocho nueve diez. ".repeat(20);
  const parts = splitText(text, 100);
  expect(parts.join("")).toBe(text);
  expect(Math.max(...parts.map((p) => p.length))).toBeLessThanOrEqual(100);
});

test("sentences cover the text and respect abbreviations", () => {
  const text = "Vi a la Sra. García ayer. ¿Vienes?\n\nSí.";
  const found = sentences(text, "es").map((r) => cut(text, r));
  expect(found.join("")).toBe(text);
  expect(found[0]).toBe("Vi a la Sra. García ayer. ");
  expect(found).toHaveLength(3);
});

test("differences finds the changed words on both sides", () => {
  const a = "I'll call you tomorrow and we'll see how to move the project.";
  const b = "I'll ring you tomorrow and we'll figure out how to move the project.";
  expect(differences(a, b).map((d) => [cut(a, d.before), cut(b, d.after)])).toEqual([
    ["call", "ring"],
    ["see", "figure out"],
  ]);
});

test("differences marks added words", () => {
  const b = "one two three";
  expect(differences("one three", b).map((d) => cut(b, d.after))).toEqual(["two"]);
});

test("pieces keeps the whole text and marks what is new", () => {
  const marked = (before: string, after: string) => {
    const all = pieces(before, after);
    expect(all.map((p) => p.text).join("")).toBe(after);
    return all.filter((p) => p.fresh).map((p) => p.text);
  };
  expect(marked("draft posts regarding breaking news", "write posts about breaking news today")).toEqual([
    "write",
    "about",
    "today",
  ]);
  expect(marked("write short posts", "write posts")).toEqual([]);
  expect(marked("call", "ring")).toEqual(["ring"]);
});

test("counterpart gives the other engine's wording", () => {
  const text = "We'll figure out how to do it.";
  const at = { start: 6, end: 16 };
  expect(cut(text, at)).toBe("figure out");
  expect(counterpart(text, at, "We'll see how to do it.")).toBe("see");
  expect(counterpart(text, at, text)).toBeUndefined();
  expect(counterpart(text, at, "Something else entirely is said here now.")).toBeUndefined();
});

test("snap grows to whole words", () => {
  const text = "figure it out, please";
  expect(cut(text, snap(words(text), { start: 2, end: 9 })!)).toBe("figure it");
  expect(snap(words(text), { start: 13, end: 14 })).toBeUndefined();
});

test("overDraft keeps the draft until a sentence is complete", () => {
  const draft = "First one here. Second one here. Third.";
  expect(overDraft("The fir", draft, "en")).toBe(draft);
  expect(overDraft("The first here. The sec", draft, "en")).toBe("The first here. Second one here. Third.");
});

test("isUrl", () => {
  expect(isUrl("https://elpais.com/noticia")).toBe(true);
  expect(isUrl("spiegel.de")).toBe(true);
  expect(isUrl("Ven a casa.es tarde")).toBe(false);
  expect(isUrl("hola")).toBe(false);
});
