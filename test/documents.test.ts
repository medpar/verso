// @vitest-environment jsdom
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { beforeEach, expect, test, vi } from "vitest";
import type { Doc } from "../src/lib/documents";

// The engine under test is a stand-in that shouts, and keeps tags as the real ones should.
const many = vi.fn(async (_engine: string, texts: string[]) => texts.map(shout));
const shout = (t: string) => t.replace(/(<\/?r\d+>)|([^<]+)/g, (_, tag, text) => tag ?? text.toUpperCase());
vi.mock("../src/lib/engines", () => ({
  keepsTags: (id: string) => id !== "google",
  usable: () => ["gemini"],
  translateMany: (engine: string, texts: string[]) => many(engine, texts),
}));
vi.mock("../src/lib/translator", () => ({ shared: () => ({ tone: "auto" }) }));

const { csv, decode, encode, html, joinLines, json, lines, plainText, readDocument, subtitles, translateSegments } =
  await import("../src/lib/documents");

const translate = (doc: Doc, engine: "gemini" | "google" = "gemini") =>
  translateSegments(doc.segments, engine, { from: "es", to: "en" }, () => {}, new AbortController().signal);
/** jsdom's Blob cannot be read as text. */
const read = (blob: Blob): Promise<Uint8Array> =>
  new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
    reader.readAsArrayBuffer(blob);
  });
const textOf = async (doc: Doc) => strFromU8(await read(await doc.build()));

beforeEach(() => {
  many.mockClear();
});

test("Markdown keeps its signs and its code", async () => {
  const doc = lines("# Título\n\n- uno\n- [ ] dos\n1. tres\n\n```\ncódigo\n```\n> cita\n\n---\n");
  await translate(doc);
  expect(await textOf(doc)).toBe("# TÍTULO\n\n- UNO\n- [ ] DOS\n1. TRES\n\n```\ncódigo\n```\n> CITA\n\n---\n");
});

test("subtitles keep their times and wrap long lines", async () => {
  const doc = subtitles(
    "1\n00:00:01,000 --> 00:00:03,000\nHola a todos y bienvenidos\na este nuevo episodio\n\n2\n00:00:04,000 --> 00:00:05,000\nVamos\n",
  );
  await translate(doc);
  expect(await textOf(doc)).toBe(
    "1\n00:00:01,000 --> 00:00:03,000\nHOLA A TODOS Y BIENVENIDOS\nA ESTE NUEVO EPISODIO\n\n2\n00:00:04,000 --> 00:00:05,000\nVAMOS\n",
  );
});

test("JSON changes values that are language and nothing else", async () => {
  const source = {
    title: "Hola",
    url: "https://a.es/b",
    id: "user_12",
    nested: [{ body: "Buenos días a todos" }],
    n: 3,
  };
  const doc = json(JSON.stringify(source, null, 4));
  await translate(doc);
  expect(JSON.parse(await textOf(doc))).toEqual({
    ...source,
    title: "HOLA",
    nested: [{ body: "BUENOS DÍAS A TODOS" }],
  });
  expect(await textOf(doc)).toContain('\n    "title"');
});

test("CSV keeps its separator and its quotes", async () => {
  const doc = csv('nombre;nota\nAna;"dijo ""hola""; y se fue"\n12;3,5\n');
  await translate(doc);
  expect(await textOf(doc)).toBe('NOMBRE;NOTA\nANA;"DIJO ""HOLA""; Y SE FUE"\n12;3,5\n');
});

test("HTML keeps its tags, scripts and code", async () => {
  const doc = html(
    "<!DOCTYPE html><html><body><p>Hola <b>a todos</b></p><script>var a = 'no'</script><code>no</code></body></html>",
  );
  expect(doc.segments.map(plainText)).toEqual(["Hola a todos"]);
  await translate(doc);
  const out = await textOf(doc);
  expect(out).toContain("<p>HOLA <b>A TODOS</b></p>");
  expect(out).toContain("var a = 'no'");
  expect(out).toMatch(/^<!doctype html>/);
});

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
const word = (body: string) => {
  const bytes = zipSync({
    "word/document.xml": strToU8(`<?xml version="1.0"?><w:document ${W}><w:body>${body}</w:body></w:document>`),
    "word/media/image1.png": new Uint8Array([1, 2, 3]),
  });
  const file = new File([bytes as Uint8Array<ArrayBuffer>], "carta.docx");
  file.arrayBuffer = async () => bytes.slice().buffer as ArrayBuffer;
  return file;
};
const BODY =
  '<w:p><w:r><w:t>Hola </w:t></w:r><w:r><w:t xml:space="preserve">a </w:t></w:r><w:r><w:rPr><w:b/></w:rPr><w:t>todos &amp; todas</w:t></w:r></w:p>' +
  "<w:p><w:r><w:t>uno</w:t><w:br/><w:t>dos</w:t></w:r></w:p><w:p><w:r><w:t>12</w:t></w:r></w:p>";

test("Word: each format keeps its words, and the rest of the file is untouched", async () => {
  const doc = await readDocument(word(BODY));
  expect(doc.segments.map(plainText)).toEqual(["Hola a todos & todas", "uno", "dos"]);
  await translate(doc);
  expect(many.mock.calls[0][1]).toEqual(["<r1>Hola a </r1><r2>todos &amp; todas</r2>", "uno", "dos"]);
  const files = unzipSync(await read(await doc.build()));
  expect([...files["word/media/image1.png"]]).toEqual([1, 2, 3]);
  const xml = strFromU8(files["word/document.xml"]);
  expect(xml).toContain("HOLA A </w:t>");
  expect(xml).toMatch(/<w:b\/><\/w:rPr><w:t[^>]*>TODOS &amp;/);
  expect(xml).toMatch(/UNO<\/w:t><w:br\/><w:t[^>]*>DOS/);
});

test("Word with an engine without tags uses the format most of the text has", async () => {
  const doc = await readDocument(word(BODY));
  await translate(doc, "google");
  expect(doc.segments[0].map((s) => s.get())).toEqual(["", "HOLA A TODOS & TODAS"]);
});

test("a list that comes back incomplete is asked for again in halves", async () => {
  many.mockImplementationOnce(async () => {
    throw Object.assign(new Error("lost part"), { kind: "other" });
  });
  const doc = lines("uno\ndos\ntres");
  await translate(doc);
  expect(await textOf(doc)).toBe("UNO\nDOS\nTRES");
  expect(many).toHaveBeenCalledTimes(3);
});

test("the same text is translated once", async () => {
  const doc = lines("hola\nhola\nadiós");
  await translate(doc);
  expect(many.mock.calls[0][1]).toEqual(["hola", "adiós"]);
  expect(await textOf(doc)).toBe("HOLA\nHOLA\nADIÓS");
});

test("tags survive reordering, and broken ones are noticed", () => {
  expect(decode(encode(["a < b", "c"]), 2)).toEqual(["a < b", "c"]);
  expect(decode("<r2>uno</r2> <r1>dos</r1>.", 2)).toEqual(["dos.", "uno "]);
  expect(decode("sin marcas", 2)).toBeUndefined();
  expect(decode("<r1>uno<r2>dos</r1>", 2)).toBeUndefined();
});

test("PDF lines become paragraphs", () => {
  const item = (text: string, x: number, y: number, size = 10) => ({ text, x, y, size, width: text.length * 5 });
  const found = joinLines([
    item("Título", 50, 700, 20),
    item("Una frase que ocupa toda la línea y se corta en es-", 50, 660),
    item("te punto y sigue por aquí hasta el final de la línea,", 50, 647),
    item("y termina.", 50, 634),
    item("Otro", 50, 621),
    item("párrafo.", 74, 621),
  ]);
  expect(found.map((p) => p.text)).toEqual([
    "Título",
    "Una frase que ocupa toda la línea y se corta en este punto y sigue por aquí hasta el final de la línea, y termina.",
    "Otro párrafo.",
  ]);
});
