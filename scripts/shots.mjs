// Takes the pictures of the website and the README from the built app. Every answer in them is real:
//   npm run build && GEMINI_API_KEY=… npm run shots
// Without a key the on-device engine answers, and the picture of the other wordings is left as it is.
import { existsSync, writeFileSync } from "node:fs";
import { chromium } from "playwright-core";
import { preview } from "vite";

const key = process.env.GEMINI_API_KEY ?? "";
const only = process.argv[2] ?? "";
const TEXT = "Hola, Marta. Mañana te llamo y vemos cómo sacar adelante el proyecto.";

const server = await preview({ preview: { port: 5198 }, logLevel: "error" });
const executablePath = [
  process.env.BROWSER,
  "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/google-chrome",
].find((b) => b && existsSync(b));
const browser = await chromium.launch({ executablePath });
// One context, so the models of the on-device engine are fetched once.
const context = await browser.newContext({
  viewport: { width: 1280, height: 800 },
  deviceScaleFactor: 2,
  serviceWorkers: "block",
});
await context.addInitScript((gemini) => {
  // Google without a key is never called from scripts.
  localStorage.setItem("verso.google-rests-until", String(Date.now() + 9e6));
  const on = gemini ? ["gemini"] : ["google", "device"];
  const engines = ["gemini", "deepl", "google", "device", "cohere"].map((id) => ({
    id,
    mode: on.includes(id) ? "live" : "off",
  }));
  const settings = {
    languages: ["es", "en", "de", "fr"],
    notesLanguage: "en",
    theme: "auto",
    engines,
    keys: { gemini },
  };
  localStorage.setItem("verso.settings", JSON.stringify(settings));
}, key);
setTimeout(() => (console.error("Took too long"), process.exit(1)), 58_000).unref();

async function open({ width = 1280, height = 800, dark = false } = {}) {
  const page = await context.newPage();
  await page.setViewportSize({ width, height });
  await page.emulateMedia({ colorScheme: dark ? "dark" : "light" });
  page.setDefaultTimeout(30_000);
  await page.goto("http://localhost:5198/");
  await page.waitForSelector("[contenteditable]");
  return page;
}

async function write(page, text) {
  await page.keyboard.type(text, { delay: 4 });
  const engine = key ? "Gemini" : "On this device";
  await page.waitForFunction((name) => document.querySelector(".status")?.textContent.includes(name), engine);
  await page.waitForFunction(() => document.querySelectorAll(".others button").length === 2);
  // The marks of what changed fade, and the controls come back.
  await page.waitForTimeout(1800);
  console.log(await page.textContent(".status"), "|", await page.textContent(".out"));
}

/** WebP through the browser, so no image library is needed. */
async function save(page, name) {
  const png = (await page.screenshot()).toString("base64");
  const helper = await browser.newPage();
  const webp = await helper.evaluate(async (data) => {
    const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob());
    const canvas = new OffscreenCanvas(image.width, image.height);
    canvas.getContext("2d").drawImage(image, 0, 0);
    const bytes = new Uint8Array(
      await (await canvas.convertToBlob({ type: "image/webp", quality: 0.9 })).arrayBuffer(),
    );
    let out = "";
    for (const b of bytes) out += String.fromCharCode(b);
    return btoa(out);
  }, png);
  await helper.close();
  writeFileSync(new URL(`../site/img/${name}.webp`, import.meta.url), Buffer.from(webp, "base64"));
}

const SIGN = `<style>*{margin:0}body{background:#f2c230;color:#1d2433;font:600 34px/1.35 Avenir Next,Helvetica,sans-serif;padding:70px 64px}
h1{font-size:72px;line-height:1.25;letter-spacing:-.02em;margin-bottom:34px}p{font-weight:500}</style>
<h1>Cerrado por<br>vacaciones</h1><p>Volvemos el lunes 2 de septiembre.</p><p>Para pedidos urgentes, llame al bar de al lado.</p>`;

const shots = {
  async app() {
    const page = await open();
    await write(page, TEXT);
    await save(page, "app");
  },
  async "app-dark"() {
    const page = await open({ dark: true });
    await write(page, TEXT);
    await save(page, "app-dark");
  },
  async phone() {
    const page = await open({ width: 390, height: 780 });
    await write(page, TEXT);
    await save(page, "phone");
  },
  async options() {
    if (!key) return;
    const page = await open();
    await write(page, TEXT);
    // The last verb of the sentence: the one with the most ways to say it.
    const at = await page.evaluate(() => {
      const text = document.querySelector(".out").firstChild;
      const found = /\b(move|moving|push|get|take|bring)\b(?!.*\b(move|moving|push|get|take|bring)\b)/.exec(text.data);
      const range = document.createRange();
      range.setStart(text, found?.index ?? 20);
      range.setEnd(text, (found?.index ?? 20) + (found?.[0].length ?? 3));
      const { x, y, width, height } = range.getBoundingClientRect();
      return [x + width / 2, y + height / 2];
    });
    await page.mouse.click(...at);
    await page.waitForFunction(() => document.querySelectorAll(".panel li[aria-disabled=false]").length > 3);
    await page.mouse.move(640, 700);
    await page.waitForTimeout(1500);
    await save(page, "options");
  },
  async word() {
    const page = await open();
    await write(page, "banco");
    await page.waitForFunction(() => document.querySelectorAll(".card dt").length > 2);
    await page.waitForTimeout(1500);
    await save(page, "word");
  },
  async picture() {
    const sign = await browser.newPage({ viewport: { width: 900, height: 600 } });
    await sign.setContent(SIGN);
    const data = (await sign.screenshot()).toString("base64");
    const page = await open();
    await page.evaluate(async (data) => {
      const files = new DataTransfer();
      const blob = await (await fetch(`data:image/png;base64,${data}`)).blob();
      files.items.add(new File([blob], "sign.png", { type: "image/png" }));
      window.dispatchEvent(new DragEvent("drop", { dataTransfer: files, cancelable: true }));
    }, data);
    await page.waitForSelector("footer >> text=Download");
    await page.evaluate(() => document.activeElement?.blur());
    await page.waitForTimeout(1500);
    await save(page, "picture");
  },
};

// Fetch the three models first, by asking for each language once.
if (!key) {
  const page = await open();
  await page.keyboard.type("Hola", { delay: 4 });
  for (const n of [2, 3, 1]) {
    const before = await page.textContent(".out");
    await page.keyboard.press(`Control+${n}`);
    if (n > 1) await page.waitForFunction((t) => ![t, ""].includes(document.querySelector(".out").textContent), before);
  }
  await page.close();
}

// Three at a time, which the free allowance of Gemini permits.
const queue = Object.entries(shots).filter(([name]) => name.includes(only));
await Promise.all(
  Array.from({ length: 3 }, async () => {
    for (let next = queue.shift(); next; next = queue.shift())
      await next[1]().catch((e) => (console.error(`✗ ${next[0]}: ${e.message}`), (process.exitCode = 1)));
  }),
);
await browser.close();
await server.close();
