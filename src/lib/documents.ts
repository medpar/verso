import { strFromU8, strToU8, unzip, zip, type Unzipped, type Zippable } from "fflate";
import { keepsTags, translateMany, usable, type EngineId } from "./engines";
import { isAbort } from "./engines/types";
import { settings } from "./settings";
import { shared } from "./translator";

/** A place in a document that holds text with one formatting. */
type Spot = { get: () => string; set: (text: string) => void };
/** Spots that read as one text: a paragraph, a cell, a subtitle. */
type Segment = Spot[];

export type Doc = {
  segments: Segment[];
  /** The file with whatever the segments say now. */
  build: () => Promise<Blob>;
  /** The kind of file `build` gives, when it is not the same as the original. */
  extension?: string;
};

export const plainText = (segment: Segment) => segment.map((s) => s.get()).join("");
const hasText = (s: string) => /\p{L}/u.test(s);

export async function readDocument(file: File): Promise<Doc> {
  const kind = extensionOf(file.name);
  switch (kind) {
    case "docx":
      return office(file, /^word\/(document|header\d*|footer\d*|footnotes|endnotes)\.xml$/, "w:p", "w:t", "w:rPr");
    case "pptx":
      return office(file, /^ppt\/(slides|notesSlides)\/[^/]+\.xml$/, "a:p", "a:t", "a:rPr");
    case "xlsx":
      return office(file, /^xl\/(sharedStrings|worksheets\/[^/]+)\.xml$/, "si,is", "t", "rPr");
    case "pdf":
      return pdf(file);
    case "html":
    case "htm":
      return html(await file.text());
    case "json":
      return json(await file.text());
    case "csv":
    case "tsv":
      return csv(await file.text());
    case "srt":
    case "vtt":
      return subtitles(await file.text());
    default:
      if (!/^text\//.test(file.type) && !/^(txt|md|markdown|text|log|tex|rst)$/.test(kind))
        throw new Error(`Verso cannot open .${kind} files yet.`);
      return lines(await file.text());
  }
}

export const extensionOf = (name: string) => /\.([^.]+)$/.exec(name)?.[1].toLowerCase() ?? "";

const asFile = (text: string, type = "text/plain") => Promise.resolve(new Blob([text], { type }));

// ---- Word, PowerPoint and Excel: XML inside a zip. Only the text changes, so everything else stays as it was.

async function office(file: File, parts: RegExp, paragraph: string, textTag: string, look: string): Promise<Doc> {
  const files = await new Promise<Unzipped>((resolve, reject) =>
    file
      .arrayBuffer()
      .then((b) =>
        unzip(new Uint8Array(b), (e, data) => (e ? reject(new Error("The file is damaged.")) : resolve(data))),
      ),
  );
  const names = Object.keys(files)
    .filter((name) => parts.test(name))
    .sort((a, b) => a.localeCompare(b, "en", { numeric: true }));
  const documents = names.map((name) => ({
    name,
    xml: new DOMParser().parseFromString(strFromU8(files[name]), "application/xml"),
  }));
  const segments = documents.flatMap(({ xml }) => paragraphs(xml, paragraph.split(","), textTag, look));
  return {
    segments,
    build: () => {
      const out: Zippable = { ...files };
      for (const { name, xml } of documents) {
        const text = new XMLSerializer().serializeToString(xml).replace(/^<\?xml[^>]*\?>\s*/, "");
        out[name] = strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n${text}`);
      }
      return new Promise((resolve, reject) =>
        zip(out, { level: 6 }, (e, data) =>
          e ? reject(e) : resolve(new Blob([data as Uint8Array<ArrayBuffer>], { type: file.type })),
        ),
      );
    },
  };
}

export function paragraphs(xml: Document, paragraphTags: string[], textTag: string, look: string): Segment[] {
  const isParagraph = (n: Node | null) => !!n && paragraphTags.includes(n.nodeName);
  const out: Segment[] = [];
  for (const tag of paragraphTags)
    for (const p of xml.getElementsByTagName(tag)) {
      let segment: Segment = [];
      let last: string | undefined;
      const flush = () => {
        if (hasText(plainText(segment))) out.push(segment);
        segment = [];
        last = undefined;
      };
      for (const node of p.getElementsByTagName("*")) {
        // A line break or a tab ends the text; what follows is translated on its own.
        if (/^(w:br|w:tab|w:cr|a:br)$/.test(node.nodeName) && node.parentNode?.nodeName !== "w:tabs") flush();
        if (node.nodeName !== textTag || node.parentNode?.nodeName === "rPh") continue;
        // Paragraphs inside this one, as in text boxes, have their own turn.
        let owner = node.parentNode;
        while (owner && !isParagraph(owner)) owner = owner.parentNode;
        if (owner !== p) continue;
        const run = node.parentElement!;
        const style = [...run.children].find((c) => c.nodeName === look);
        const formatting = style
          ? new XMLSerializer().serializeToString(style).replace(/ (w:rsid\w*|lang|dirty|err)="[^"]*"/g, "")
          : "";
        const previous = segment[segment.length - 1] as (Spot & { more?: Element[] }) | undefined;
        if (previous && formatting === last) {
          // Word splits a phrase into many runs that look the same. Read them as one.
          previous.more!.push(node);
          continue;
        }
        last = formatting;
        const more: Element[] = [];
        const spot: Spot & { more: Element[] } = {
          more,
          get: () => (node.textContent ?? "") + more.map((m) => m.textContent ?? "").join(""),
          set: (text) => {
            node.textContent = text;
            node.setAttribute("xml:space", "preserve");
            for (const m of more) m.textContent = "";
          },
        };
        segment.push(spot);
      }
      flush();
    }
  return out;
}

// ---- Text formats

/** A piece of a text file: text to translate, or something to leave alone. */
function pieces(list: (string | { text: string })[], join = ""): { segments: Segment[]; text: () => string } {
  return {
    segments: list.flatMap((p) =>
      typeof p === "object" && hasText(p.text) ? [[{ get: () => p.text, set: (t: string) => (p.text = t) }]] : [],
    ),
    text: () => list.map((p) => (typeof p === "string" ? p : p.text)).join(join),
  };
}

/** Plain text and Markdown, line by line, keeping list signs, headings and code blocks. */
export function lines(text: string): Doc {
  let code = false;
  const list = text.split("\n").flatMap((line, i): (string | { text: string })[] => {
    const start = i ? "\n" : "";
    if (/^\s*(```|~~~)/.test(line)) {
      code = !code;
      return [start + line];
    }
    if (code || /^\s*([-*_=|: ]{3,}|\[[^\]]+\]:.*)$/.test(line)) return [start + line];
    const [, sign, rest, end] = /^(\s*(?:#{1,6}\s+|[-*+]\s+(?:\[[ x]\]\s+)?|\d+[.)]\s+|>\s*)*)(.*?)(\s*)$/.exec(line)!;
    return [start + sign, { text: rest }, end];
  });
  const { segments, text: all } = pieces(list);
  return { segments, build: () => asFile(all()) };
}

export function subtitles(text: string): Doc {
  const spots: { text: string; rows: number }[] = [];
  const end = /\s*$/.exec(text)![0];
  const blocks = text
    .trimEnd()
    .split(/(\r?\n(?:\r?\n)+)/)
    .map((block, i) => {
      if (i % 2) return block;
      const rows = block.split(/\r?\n/);
      const time = rows.findIndex((r) => r.includes("-->"));
      if (time < 0 || time === rows.length - 1) return block;
      const spot = { text: rows.slice(time + 1).join(" "), rows: rows.length - time - 1 };
      spots.push(spot);
      return { head: rows.slice(0, time + 1).join("\n"), spot };
    });
  const wrap = ({ text: t, rows }: { text: string; rows: number }) => {
    if (rows < 2 || t.length < 38) return t;
    const middle = t.length / 2;
    const spaces = [...t.matchAll(/\s/g)].map((m) => m.index);
    const cut = spaces.sort((a, b) => Math.abs(a - middle) - Math.abs(b - middle))[0];
    return cut === undefined ? t : `${t.slice(0, cut)}\n${t.slice(cut + 1)}`;
  };
  return {
    segments: spots.filter((s) => hasText(s.text)).map((s) => [{ get: () => s.text, set: (t) => (s.text = t) }]),
    build: () => asFile(blocks.map((b) => (typeof b === "string" ? b : `${b.head}\n${wrap(b.spot)}`)).join("") + end),
  };
}

/** Values that are addresses, codes or identifiers rather than language. */
const technical = (s: string) =>
  /^(https?:|mailto:|\/|\.\/|#|data:)|^[\w.-]+@[\w.-]+$|^[a-z0-9]*[_\d/\\][\w/\\.-]*$|^[a-z]+(-[a-z]+)+$/i.test(
    s.trim(),
  );

export function json(text: string): Doc {
  const data = { root: JSON.parse(text) as unknown };
  const segments: Segment[] = [];
  const walk = (holder: Record<string, unknown>, key: string) => {
    const value = holder[key];
    if (typeof value === "string") {
      if (hasText(value) && !technical(value))
        segments.push([{ get: () => holder[key] as string, set: (t) => (holder[key] = t) }]);
    } else if (value && typeof value === "object")
      for (const k of Object.keys(value)) walk(value as Record<string, unknown>, k);
  };
  walk(data, "root");
  const indent = /\n([ \t]+)"/.exec(text)?.[1] ?? (text.includes("\n") ? 2 : 0);
  return {
    segments,
    build: () =>
      asFile(JSON.stringify(data.root, null, indent) + (text.endsWith("\n") ? "\n" : ""), "application/json"),
  };
}

export function csv(text: string): Doc {
  const head = text.slice(0, text.indexOf("\n") + 1 || undefined);
  const mark = [",", ";", "\t"].sort((a, b) => head.split(b).length - head.split(a).length)[0];
  const rows: { text: string }[][] = [[]];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') cell += text[i++];
      else quoted = false;
    } else if (c === '"' && !cell) quoted = true;
    else if (c === mark || c === "\n") {
      rows[rows.length - 1].push({ text: cell.replace(/\r$/, "") });
      cell = "";
      if (c === "\n") rows.push([]);
    } else cell += c;
  }
  if (cell || rows[rows.length - 1].length) rows[rows.length - 1].push({ text: cell });
  else rows.pop();
  const write = (t: string) => (t.includes(mark) || /["\n]/.test(t) ? `"${t.replaceAll('"', '""')}"` : t);
  return {
    segments: rows
      .flat()
      .flatMap((c) =>
        hasText(c.text) && !technical(c.text) ? [[{ get: () => c.text, set: (t: string) => (c.text = t) }]] : [],
      ),
    build: () => asFile(rows.map((r) => r.map((c) => write(c.text)).join(mark)).join("\n") + "\n", "text/csv"),
  };
}

const INLINE = /^(A|ABBR|B|BDI|BDO|CITE|DEL|EM|FONT|I|INS|LABEL|MARK|Q|S|SMALL|SPAN|STRONG|SUB|SUP|U)$/;

export function html(text: string): Doc {
  const page = new DOMParser().parseFromString(text, "text/html");
  const groups = new Map<Element, Segment>();
  const walker = page.createTreeWalker(page.documentElement, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const node = walker.currentNode as Text;
    if (node.parentElement?.closest("script,style,code,pre,noscript,template,svg,[translate=no]") || !node.data.trim())
      continue;
    let block = node.parentElement!;
    while (INLINE.test(block.tagName) && block.parentElement) block = block.parentElement;
    if (!groups.has(block)) groups.set(block, []);
    groups.get(block)!.push({ get: () => node.data.replace(/\s+/g, " "), set: (t) => (node.data = t) });
  }
  return {
    segments: [...groups.values()].filter((s) => hasText(plainText(s))),
    build: () =>
      asFile(`${/^\s*<!doctype/i.test(text) ? "<!doctype html>\n" : ""}${page.documentElement.outerHTML}`, "text/html"),
  };
}

// ---- PDF: the text comes out as paragraphs and goes into a Word file

async function pdf(file: File): Promise<Doc> {
  const [reader, { default: workerUrl }] = await Promise.all([
    import("pdfjs-dist"),
    import("pdfjs-dist/build/pdf.worker.min.mjs?url"),
  ]);
  reader.GlobalWorkerOptions.workerSrc = workerUrl;
  const task = reader.getDocument({ data: await file.arrayBuffer() });
  const document = await task.promise.catch((e: Error) => {
    throw new Error(e.name === "PasswordException" ? "This PDF has a password." : "The PDF could not be read.");
  });
  const found: { text: string; size: number; page: number }[] = [];
  for (let page = 1; page <= document.numPages; page++) {
    const { items } = await (await document.getPage(page)).getTextContent();
    found.push(
      ...joinLines(
        items.flatMap((i) =>
          "str" in i
            ? [
                {
                  text: i.str,
                  x: i.transform[4],
                  y: i.transform[5],
                  size: Math.hypot(i.transform[2], i.transform[3]),
                  width: i.width,
                },
              ]
            : [],
        ),
      ).map((p) => ({ ...p, page })),
    );
  }
  await task.destroy();
  if (!found.length) throw new Error("This PDF has no text, only pictures of it. Open its pages as images instead.");
  return {
    segments: found.map((p) => [{ get: () => p.text, set: (t) => (p.text = t) }]),
    build: () => wordFile(found),
    extension: "docx",
  };
}

type PdfText = { text: string; x: number; y: number; size: number; width: number };

/** Words on a page -> lines -> paragraphs, by looking at the gaps between them. */
export function joinLines(items: PdfText[]): { text: string; size: number }[] {
  const rows: (PdfText & { end: number })[] = [];
  for (const item of items) {
    if (!item.text.trim() && !item.width) continue;
    const row = rows[rows.length - 1];
    if (row && Math.abs(row.y - item.y) < row.size * 0.4 && item.x >= row.end - row.size) {
      const gap = item.x - row.end > row.size * 0.15 && !/\s$/.test(row.text) && !/^\s/.test(item.text);
      row.text += (gap ? " " : "") + item.text;
      row.end = item.x + item.width;
      row.size = Math.max(row.size, item.size);
    } else if (item.text.trim()) rows.push({ ...item, end: item.x + item.width });
  }
  const out: { text: string; size: number }[] = [];
  const widest = Math.max(...rows.map((r) => r.end));
  let above: (typeof rows)[number] | undefined;
  for (const row of rows) {
    const last = out[out.length - 1];
    const close =
      above && above.y - row.y > 0 && above.y - row.y < row.size * 1.75 && Math.abs(above.size - row.size) < 1;
    const list = /^\s*([•‣◦–-]|\d+[.)])\s/.test(row.text);
    // A line that stops early is the last one of its paragraph.
    const ended = above && above.end < widest * (/[.!?:]\s*$/.test(above.text) ? 0.85 : 0.6);
    if (last && close && !list && !ended)
      last.text =
        /[\p{L}]-$/u.test(last.text) && /^\p{Ll}/u.test(row.text)
          ? last.text.slice(0, -1) + row.text
          : `${last.text.trimEnd()} ${row.text.trimStart()}`;
    else out.push({ text: row.text.trim(), size: row.size });
    above = row;
  }
  return out.filter((p) => p.text);
}

function wordFile(list: { text: string; size: number; page: number }[]): Promise<Blob> {
  const escape = (t: string) => t.replace(/[<>&]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;" })[c]!);
  const body = list
    .map(({ text, size, page }, i) => {
      const turn = i && list[i - 1].page !== page ? "<w:pageBreakBefore/>" : "";
      const points = Math.min(72, Math.max(12, Math.round(size * 2)));
      return `<w:p><w:pPr>${turn}<w:spacing w:after="160"/></w:pPr><w:r><w:rPr><w:sz w:val="${points}"/></w:rPr><w:t xml:space="preserve">${escape(text)}</w:t></w:r></w:p>`;
    })
    .join("");
  const start = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
  const files: Zippable = {
    "[Content_Types].xml": strToU8(
      `${start}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`,
    ),
    "_rels/.rels": strToU8(
      `${start}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`,
    ),
    "word/document.xml": strToU8(
      `${start}<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}</w:body></w:document>`,
    ),
  };
  return new Promise((resolve, reject) =>
    zip(files, (e, data) => (e ? reject(e) : resolve(new Blob([data as Uint8Array<ArrayBuffer>])))),
  );
}

// ---- Translating

const escapeXml = (t: string) => t.replaceAll("&", "&amp;").replaceAll("<", "&lt;");
const unescapeXml = (t: string) => t.replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&amp;", "&");

/** A segment with several formats, as `<r1>…</r1><r2>…</r2>`. */
export const encode = (texts: string[]) => texts.map((t, i) => `<r${i + 1}>${escapeXml(t)}</r${i + 1}>`).join("");

/** The text of each format again, or undefined when the tags came back broken. */
export function decode(answer: string, count: number): string[] | undefined {
  const out = Array.from({ length: count }, () => "");
  let at = 0;
  let last = -1;
  for (const m of answer.matchAll(/<r(\d+)>([\s\S]*?)<\/r\1>/g)) {
    const i = Number(m[1]) - 1;
    if (i >= count) return undefined;
    const between = answer.slice(at, m.index);
    if (last >= 0) out[last] += between;
    else out[i] += between;
    out[i] += m[2];
    last = i;
    at = m.index + m[0].length;
  }
  if (last < 0) return undefined;
  out[last] += answer.slice(at);
  return out.some((t) => /<\/?r\d+>/.test(t)) ? undefined : out.map(unescapeXml);
}

/** Puts a translation without formatting into the format that most of the text had. */
function fillLargest(segment: Segment, text: string): void {
  const sizes = segment.map((s) => s.get().length);
  const largest = sizes.indexOf(Math.max(...sizes));
  segment.forEach((s, i) => s.set(i === largest ? text : ""));
}

const LIMITS: Record<EngineId, { items: number; letters: number; at: number }> = {
  gemini: { items: 40, letters: 3500, at: 4 },
  cohere: { items: 30, letters: 2500, at: 2 },
  deepl: { items: 50, letters: 40000, at: 3 },
  google: { items: 60, letters: 4000, at: 1 },
  device: { items: 12, letters: 3000, at: 1 },
};

/** Engines for many texts, best first. Google without a key would be blocked at once, so it comes last. */
export function documentEngines(from: string, to: string): EngineId[] {
  const able = usable(from, to);
  const place = (id: EngineId) => (id === "google" && !settings.keys.google ? 2 : id === "device" ? 1 : 0);
  return [...able].sort((a, b) => place(a) - place(b));
}

export async function translateSegments(
  segments: Segment[],
  engine: EngineId,
  languages: { from: string; to: string },
  onDone: (indexes: number[]) => void,
  signal: AbortSignal,
): Promise<void> {
  const { items, letters, at } = LIMITS[engine];
  const tags = keepsTags(engine);
  const texts = segments.map((s) => (tags && s.length > 1 ? encode(s.map((spot) => spot.get())) : plainText(s)));

  // The same text, such as a repeated header, is translated once.
  const places = new Map<string, number[]>();
  texts.forEach((t, i) => places.set(t, [...(places.get(t) ?? []), i]));
  const batches: string[][] = [[]];
  let size = 0;
  for (const text of places.keys()) {
    const batch = batches[batches.length - 1];
    if (batch.length && (batch.length >= items || size + text.length > letters)) {
      batches.push([text]);
      size = text.length;
    } else {
      batch.push(text);
      size += text.length;
    }
  }

  const run = async (batch: string[]): Promise<void> => {
    let answers: string[];
    try {
      answers = await translateMany(engine, batch, { ...shared(), ...languages }, { signal });
    } catch (e) {
      if (isAbort(e) || signal.aborted || batch.length < 2 || (e as { kind?: string }).kind !== "other") throw e;
      // A model can lose count in a long list. Smaller lists go through.
      const half = Math.ceil(batch.length / 2);
      await run(batch.slice(0, half));
      return run(batch.slice(half));
    }
    const done: number[] = [];
    batch.forEach((text, i) => {
      for (const index of places.get(text)!) {
        const segment = segments[index];
        const parts = tags && segment.length > 1 ? decode(answers[i], segment.length) : undefined;
        if (parts) segment.forEach((spot, j) => spot.set(parts[j]));
        else
          fillLargest(
            segment,
            tags && segment.length > 1 ? unescapeXml(answers[i].replace(/<\/?r\d+>/g, "")) : answers[i],
          );
        done.push(index);
      }
    });
    onDone(done);
  };

  const queue = batches.filter((b) => b.length);
  await Promise.all(
    Array.from({ length: at }, async () => {
      for (let batch = queue.shift(); batch; batch = queue.shift()) await run(batch);
    }),
  );
}
