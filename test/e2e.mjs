// The whole app in a real browser, with a stand-in for Gemini: no key, no network and no cost. Run `npm run e2e`.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { chromium } from "playwright-core";
import { preview } from "vite";

const BROWSERS = [
  process.env.BROWSER,
  "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/google-chrome",
];
const server = await preview({ preview: { port: 5199 }, logLevel: "error" });
const browser = await chromium.launch({ executablePath: BROWSERS.find((b) => b && existsSync(b)) });
setTimeout(() => (console.error("Took too long"), process.exit(1)), 55_000).unref();

// The shortcuts while writing: Control on a Mac, Alt elsewhere.
const MOD = process.platform === "darwin" ? "Control" : "Alt";

const WORDS = {
  English: "I will call you tomorrow.",
  German: "Ich rufe dich morgen an.",
  French: "Je t’appelle demain.",
  Spanish: "Mañana te llamo.",
};

/** What Gemini would say, by what it was asked. */
function answer({ system_instruction: system, input, response_format: format }) {
  if (/under the code of its language/.test(system))
    return Object.fromEntries(
      Object.entries(format.schema.properties).map(([code, { description }]) => [code, WORDS[description]]),
    );
  if (/other ways to say the part|as the person wishes/.test(system))
    return {
      options: [
        { text: "ring", note: "británico", full: "I will ring you tomorrow." },
        { text: "phone", note: "", full: "I will phone you tomorrow." },
      ],
    };
  if (/in 3 ways/.test(system)) return { options: [{ text: "Expect my call tomorrow.", note: "formal" }] };
  if (/dictionary/.test(system))
    return {
      senses: [
        { word: "the bench", pos: "noun", note: "para sentarse", example: "Un banco.", exampleTranslation: "A bench." },
      ],
    };
  if (/^Rewrite/.test(system)) return "Call you tomorrow!";
  if (/You explain/.test(system)) return "«Te llamo» usa el presente.";
  if (/text in the picture/.test(system))
    return {
      blocks: [{ box: [100, 100, 300, 900], text: "Cerrado por vacaciones", translation: "Closed for holidays" }],
    };
  if (/JSON array/.test(system)) return { texts: JSON.parse(input).map((t) => t.toUpperCase()) };
  const language = /into (\w+)/.exec(system)[1];
  return input.trim() === "banco" ? "bank" : WORDS[language];
}

async function newPage(settings = {}, { url = "http://localhost:5199/", ...options } = {}) {
  const context = await browser.newContext({
    serviceWorkers: "block",
    permissions: ["clipboard-read", "clipboard-write"],
    viewport: { width: 1280, height: 800 },
    ...options,
  });
  const asked = [];
  await context.route(/^https?:\/\/(?!localhost)/, async (route) => {
    const request = route.request();
    if (!request.url().includes("generativelanguage")) return route.abort();
    const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 200, headers });
    const body = request.postDataJSON();
    asked.push(body);
    const said = answer(body);
    const text = typeof said === "string" ? said : JSON.stringify(said);
    const events = text
      .match(/[\s\S]{1,9}/g)
      .map((t) => `data: ${JSON.stringify({ event_type: "step.delta", delta: { type: "text", text: t } })}\n\n`);
    await route.fulfill({
      status: 200,
      headers: { ...headers, "content-type": "text/event-stream" },
      body: events.join(""),
    });
  });
  await context.addInitScript((extra) => {
    if (localStorage.getItem("verso.settings")) return;
    const engines = [
      { id: "gemini", mode: "live" },
      ...["deepl", "google", "device", "cohere"].map((id) => ({ id, mode: "off" })),
    ];
    const base = { languages: ["es", "en", "de", "fr"], engines, keys: { gemini: "stand-in" }, notesLanguage: "es" };
    localStorage.setItem("verso.settings", JSON.stringify({ ...base, ...extra }));
  }, settings);
  const page = await context.newPage();
  page.setDefaultTimeout(process.env.CI ? 12_000 : 6000);
  page.on("pageerror", (e) => assert.fail(`Error in the page: ${e.message}`));
  await page.goto(url);
  await page.waitForSelector("[contenteditable]");
  const out = () =>
    page.evaluate(() =>
      [...document.querySelector(".out").childNodes].map((n) => (n.nodeType === 3 ? n.data : "")).join(""),
    );
  const until = (text) =>
    page.waitForFunction(
      (t) =>
        [...document.querySelector(".out").childNodes].map((n) => (n.nodeType === 3 ? n.data : "")).join("") === t &&
        !document.querySelector(".status")?.textContent.includes("Getting"),
      text,
    );
  const clipboard = () => page.evaluate(() => navigator.clipboard.readText());
  return { page, out, until, clipboard, asked, context };
}

const tests = {
  async "type, translate, copy with Enter"() {
    const { page, until, clipboard, asked } = await newPage();
    await page.keyboard.type("Mañana te llamo");
    // Pressed before the translation is there: it waits for it and copies it.
    await page.keyboard.press("Enter");
    await until(WORDS.English);
    await page.waitForFunction(() => document.querySelector(".status").textContent.includes("Copied"));
    assert.equal(await clipboard(), WORDS.English);
    await page.waitForFunction(() => document.querySelectorAll(".others button").length === 2);
    assert.ok(asked.length <= 2, `${asked.length} requests for one text`);
  },
  async "languages: detect, flip, choose, swap"() {
    const { page, until, out } = await newPage();
    await page.keyboard.type("Ich rufe dich morgen an");
    await until(WORDS.Spanish);
    assert.equal(await page.textContent("header .on"), "German");
    await page.keyboard.press(MOD + "+2");
    await until(WORDS.English);
    await page.keyboard.press(MOD + "+x");
    await until(WORDS.German);
    assert.equal(await page.textContent("[contenteditable]"), WORDS.English);
    await page.keyboard.press(MOD + "+i");
    await page.keyboard.type("frenc");
    await page.keyboard.press("Enter");
    await until(WORDS.French);
    assert.equal(await out(), WORDS.French);
  },
  async "other ways to say a word, by keyboard and by mouse"() {
    const { page, until } = await newPage();
    await page.keyboard.type("Mañana te llamo.");
    await until(WORDS.English);
    await page.focus(".out");
    for (const key of ["ArrowRight", "ArrowRight", "ArrowRight"]) await page.keyboard.press(key);
    await page.waitForSelector(".panel li");
    await page.keyboard.press("ArrowDown");
    await until("I will ring you tomorrow.");
    await page.keyboard.press("ArrowDown");
    await until("I will phone you tomorrow.");
    await page.keyboard.press("Escape");
    await until(WORDS.English);
    const at = await page.evaluate(() => {
      const range = document.createRange();
      const text = document.querySelector(".out").firstChild;
      range.setStart(text, 7);
      range.setEnd(text, 11);
      const { x, y, width, height } = range.getBoundingClientRect();
      return [x + width / 2, y + height / 2];
    });
    await page.mouse.click(...at);
    await page.click(".panel li:first-child");
    await until("I will ring you tomorrow.");
    await page.keyboard.press("z");
    await until(WORDS.English);
  },
  async "rewrite, explain and compare"() {
    const { page, until } = await newPage();
    await page.keyboard.type("Mañana te llamo.");
    await until(WORDS.English);
    await page.keyboard.press(MOD + "+r");
    await page.keyboard.type("as a text message");
    await page.keyboard.press("Enter");
    await until("Call you tomorrow!");
    assert.equal(await page.locator(".panel").count(), 0);
    await page.keyboard.press("q");
    await page.waitForFunction(() => document.querySelector(".panel")?.textContent.includes("usa el presente"));
    await page.keyboard.press("Escape");
    assert.equal(await page.locator(".panel").count(), 0);
  },
  async "a word gets its meanings"() {
    const { page, until } = await newPage();
    await page.keyboard.type("banco");
    await until("bank");
    await page.click(".card dt button");
    await until("the bench");
  },
  async "clear, bring back, history, save and search"() {
    const { page, until } = await newPage();
    await page.keyboard.type("Mañana te llamo.");
    await until(WORDS.English);
    await page.keyboard.press(MOD + "+s");
    await page.waitForFunction(() => document.querySelector(".status").textContent === "Saved");
    await page.keyboard.press("Escape");
    assert.equal(await page.textContent("[contenteditable]"), "");
    await page.keyboard.press("ArrowUp");
    await until(WORDS.English);
    await page.keyboard.press("Escape");
    await page.keyboard.press(MOD + "+y");
    await page.click("text=Saved >> nth=0");
    await page.keyboard.press("Tab");
    await page.fill(".history input", "manana");
    await page.waitForFunction(() => document.querySelectorAll(".history li").length === 1);
    await page.focus(".history input");
    await page.keyboard.press("Enter");
    await until(WORDS.English);
  },
  async "links open with their text"() {
    const { until, page } = await newPage({}, { url: "http://localhost:5199/#q=Hola%20a%20todos&from=es&to=de" });
    await until(WORDS.German);
    assert.equal(new URL(page.url()).hash, "");
  },
  async "new lines, and Enter as the person wants it"() {
    const { page, clipboard } = await newPage({ enter: "newline" });
    await page.keyboard.type("Hola");
    await page.keyboard.press("Enter");
    await page.keyboard.type("Marta");
    assert.equal(
      (await page.evaluate(() => document.querySelector("[contenteditable]").innerText)).trim(),
      "Hola\nMarta",
    );
    await page.keyboard.press("Meta+Enter");
    await page.waitForFunction(() => document.querySelector(".status").textContent.includes("Copied"));
    assert.equal(await clipboard(), WORDS.English);
  },
  async "documents translate and download"() {
    const { page } = await newPage();
    await page.evaluate(() => {
      const data = new DataTransfer();
      data.items.add(new File(["# Hola a todos\n\nMañana hablamos con calma del proyecto.\n"], "notas.md"));
      window.dispatchEvent(new DragEvent("drop", { dataTransfer: data, cancelable: true }));
    });
    const [file] = await Promise.all([page.waitForEvent("download"), page.click("footer >> text=Download")]);
    assert.equal(file.suggestedFilename(), "notas (English).md");
    const { readFileSync } = await import("node:fs");
    assert.equal(
      readFileSync(await file.path(), "utf8"),
      "# HOLA A TODOS\n\nMAÑANA HABLAMOS CON CALMA DEL PROYECTO.\n",
    );
  },
  async "on a first visit without Google, the on-device engine is fetched"() {
    const engines = ["google", "device"].map((id) => ({ id, mode: "live" }));
    const { page } = await newPage({ engines, keys: {}, download: "auto" });
    const [request] = await Promise.all([
      page.waitForRequest(/\/models\/.*esen/),
      page.keyboard.type("Mañana te llamo."),
    ]);
    assert.ok(request);
    // Google is asked after its pause, refuses, and the files are still on their way or have failed: never a blank page.
    await page.waitForSelector(".aside");
  },
  async "a picture in your own language goes into another one"() {
    const { page, asked } = await newPage();
    await page.evaluate(async () => {
      const canvas = new OffscreenCanvas(400, 200);
      canvas.getContext("2d").fillRect(0, 0, 400, 200);
      const data = new DataTransfer();
      data.items.add(new File([await canvas.convertToBlob()], "sign.png", { type: "image/png" }));
      window.dispatchEvent(new DragEvent("drop", { dataTransfer: data, cancelable: true }));
    });
    await page.waitForSelector("footer >> text=Download");
    assert.equal(await page.textContent("header .on"), "English");
    assert.match(asked[0].system_instruction, /into Spanish[^]*into English instead/);
    assert.equal(asked.length, 1);
  },
  async "nothing overflows on a phone"() {
    const { page, until } = await newPage(
      {},
      { viewport: { width: 375, height: 700 }, hasTouch: true, isMobile: true },
    );
    await page.tap("[contenteditable]");
    await page.keyboard.type("Mañana te llamo.");
    await until(WORDS.English);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "scrolls sideways");
  },
};

let failed = 0;
const chosen = Object.entries(tests).filter(([name]) => name.includes(process.argv[2] ?? ""));
// All pages of a browser share one clipboard, so the tests that copy go one after another.
const copies = (name) => /Enter/.test(name);
const lanes = [chosen.filter(([name]) => copies(name))];
const others = chosen.filter(([name]) => !copies(name));
while (others.length) for (const i of [1, 2]) (lanes[i] ??= []).push(...others.splice(0, 1));
await Promise.all(
  lanes.map(async (lane) => {
    for (const [name, run] of lane)
      try {
        await run();
        console.log(`✓ ${name}`);
      } catch (e) {
        failed++;
        console.log(
          `✗ ${name}\n  ${String(e.stack)
            .split("\n")
            .filter((l) => !l.includes("node_modules"))
            .slice(0, 6)
            .join("\n  ")}`,
        );
      }
  }),
);
await browser.close();
await server.close();
process.exit(failed ? 1 : 0);
