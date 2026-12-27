// Builds the website from site/ into dist/about, which Vercel serves at /about/ and GitHub Pages as its own site.
import { cpSync, readFileSync, writeFileSync } from "node:fs";

const out = process.argv[2] ?? "dist/about";
cpSync("site", out, { recursive: true });
for (const font of ["quattro.woff2", "quattro-bold.woff2"]) cpSync(`public/fonts/${font}`, `${out}/fonts/${font}`);

// Diagrams go inside the page so they use its font.
const page = readFileSync("site/index.html", "utf8").replace(/<!-- svg:(\w+) -->/g, (_, name) =>
  readFileSync(`site/img/${name}.svg`, "utf8"),
);
writeFileSync(`${out}/index.html`, page);
