// Rewrites src/lib/device/{models,pairs}.json from Mozilla's public registry of translation models (MPL-2.0).
import { writeFileSync } from "node:fs";

const BUCKET = "https://storage.googleapis.com/moz-fx-translations-data--303e-prod-translations-data";
const { models } = await (await fetch(`${BUCKET}/db/models.json`)).json();

// Some languages have one build for phones and one for computers; the phone one is as good and a third smaller.
const RANK = ["Release", "Release Android", "Release Desktop"];
const chosen = Object.entries(models)
  .map(([pair, list]) => [
    pair,
    list
      .filter((m) => RANK.includes(m.releaseStatus))
      .sort((a, b) => RANK.indexOf(a.releaseStatus) - RANK.indexOf(b.releaseStatus))[0],
  ])
  .filter(([, model]) => model)
  .sort(([a], [b]) => (a < b ? -1 : 1));

async function file({ path, uncompressedHash }) {
  const head = await fetch(`${BUCKET}/${path}`, { method: "HEAD" });
  if (!head.ok) throw new Error(`${head.status} ${path}`);
  return [
    path.replace(/^models\//, ""),
    Number(head.headers.get("content-length")),
    ...(uncompressedHash ? [uncompressedHash] : []),
  ];
}

const out = {};
const queue = [...chosen];
await Promise.all(
  Array.from({ length: 12 }, async () => {
    for (let next = queue.shift(); next; next = queue.shift()) {
      const [pair, { files: f }] = next;
      // Order matters: model, shortlist, then one or two vocabularies.
      const parts = [f.model, f.lexicalShortlist, ...(f.vocab ? [f.vocab] : [f.srcVocab, f.trgVocab])];
      out[pair] = await Promise.all(parts.map(file));
    }
  }),
);

const write = (name, content) => writeFileSync(new URL(`../src/lib/device/${name}.json`, import.meta.url), content);
const pairs = chosen.map(([pair]) => pair);
write("models", `{\n${pairs.map((p) => `${JSON.stringify(p)}: ${JSON.stringify(out[p])}`).join(",\n")}\n}\n`);
// What the page needs to know without loading the list: languages that can go to English, and come from it.
const covered = {
  from: pairs.filter((p) => p.endsWith("-en")).map((p) => p.slice(0, -3)),
  to: pairs.filter((p) => p.startsWith("en-")).map((p) => p.slice(3)),
};
write("pairs", JSON.stringify(covered, null, 2) + "\n");
console.log(pairs.length, "directions");
