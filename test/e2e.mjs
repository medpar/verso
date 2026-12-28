// The whole app in a real browser, with a stand-in for Gemini: no key, no network and no cost. Run `npm run e2e`.
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { chromium } from "playwright-core";
import { preview } from "vite";

const BROWSERS = [
  process.env.BROWSER,
  "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/google-chrome",
];
// The private copy, at verso.localhost, has its own keys on the server.
process.env.GEMINI_API_KEY = "server-stand-in";
const throughServer = [];
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, init) => {
  if (!String(url).includes("generativelanguage")) return realFetch(url, init);
  const body = JSON.parse(Buffer.from(init.body).toString());
  throughServer.push({ key: init.headers["x-goog-api-key"], body });
  return new Response(streamed(body), { headers: { "content-type": "text/event-stream" } });
};

const PORT = Number(process.env.PORT ?? 5199);
const server = await preview({ preview: { port: PORT }, logLevel: "error" });
const launch = () => chromium.launch({ executablePath: BROWSERS.find((b) => b && existsSync(b)) });
const browser = await launch();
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
  if (/one for each `reason`/.test(system))
    return {
      options: [
        { reason: "natural", text: "give you a call tomorrow", full: "I will give you a call tomorrow." },
        { reason: "shorter", text: "call tomorrow", full: "I will call tomorrow." },
        {
          reason: "formal",
          text: "contact you by telephone tomorrow, whenever it is most convenient for you and for everybody else",
          full: "I will contact you by telephone tomorrow, whenever it is most convenient for you and for everybody else.",
        },
        // The same as what is there: not another way to say it.
        { reason: "casual", text: "call you tomorrow", full: "I will call you tomorrow." },
      ],
    };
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
  if (/^Gracias/.test(input)) return "Thank you. I will never forget everything that you have done for us this year.";
  return input.trim() === "banco" ? "bank" : WORDS[language];
}

/** The same as the stream that Gemini sends. */
function streamed(body) {
  const said = answer(body);
  return (typeof said === "string" ? said : JSON.stringify(said))
    .match(/[\s\S]{1,9}/g)
    .map((t) => `data: ${JSON.stringify({ event_type: "step.delta", delta: { type: "text", text: t } })}\n\n`)
    .join("");
}

async function newPage(settings = {}, { url = `http://localhost:${PORT}/`, within = browser, ...options } = {}) {
  const context = await within.newContext({
    serviceWorkers: "block",
    permissions: ["clipboard-read", "clipboard-write"],
    viewport: { width: 1280, height: 800 },
    ...options,
  });
  const asked = [];
  await context.route(/^https?:\/\/(?!(verso\.)?localhost)/, async (route) => {
    const request = route.request();
    if (!request.url().includes("generativelanguage")) return route.abort();
    const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 200, headers });
    const body = request.postDataJSON();
    asked.push(body);
    await route.fulfill({
      status: 200,
      headers: { ...headers, "content-type": "text/event-stream" },
      body: streamed(body),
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
  if (!url.includes("verso.localhost")) await page.waitForSelector("[contenteditable]");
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

/** A choice that is there, and not a place kept for one that is on its way. */
const READY = ".panel li[aria-disabled=false]";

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
    // A slow machine may pause in the middle of the text, which is a text of its own.
    const whole = asked.filter(({ input }) => input.trim() === "Mañana te llamo");
    assert.ok(whole.length <= 2, `${whole.length} requests for one text`);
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
  async "Tab goes to the other text, which can be written in too"() {
    const { page, until, out, asked } = await newPage();
    const sides = () =>
      page.evaluate(() =>
        [document.querySelector("[contenteditable]"), document.querySelector(".out")].map((e) =>
          e.getBoundingClientRect().left < innerWidth / 2 ? "left" : "right",
        ),
      );
    const written = () => page.textContent("[contenteditable]");
    await page.keyboard.type("Mañana te llamo.");
    await until(WORDS.English);
    await page.waitForFunction(() => document.querySelectorAll(".others button").length === 2);
    const before = asked.length;
    await page.keyboard.press("Tab");
    await until("Mañana te llamo.");
    // Nothing moved but the cursor, and nothing was asked again.
    assert.deepEqual([await written(), await sides()], [WORDS.English, ["right", "left"]]);
    await page.waitForSelector(".caret.shown");
    await page.waitForTimeout(900);
    assert.equal(asked.length, before);
    await page.keyboard.type(" Bye.");
    while (!asked.some(({ input }) => input === `${WORDS.English} Bye.`)) await page.waitForTimeout(50);
    await page.waitForFunction(() => document.querySelector(".out").ariaBusy === "false");
    await page.keyboard.press("Tab");
    await until(`${WORDS.English} Bye.`);
    assert.deepEqual([await written(), await sides()], [WORDS.Spanish, ["left", "right"]]);

    // On an empty page it chooses the language to write in, and Escape starts again on the left.
    await page.keyboard.press("Escape");
    await page.keyboard.press("Tab");
    assert.deepEqual(await sides(), ["right", "left"]);
    await page.keyboard.type("pain");
    await until(WORDS.Spanish);
    await page.keyboard.press("Escape");
    assert.deepEqual([await written(), await out(), await sides()], ["", "", ["left", "right"]]);
    await page.click(".out");
    assert.deepEqual(await sides(), ["right", "left"]);
    assert.equal(await page.evaluate(() => document.activeElement.isContentEditable), true);
  },
  async "other ways to say a word, by keyboard and by mouse"() {
    const { page, until } = await newPage();
    await page.keyboard.type("Mañana te llamo.");
    await until(WORDS.English);
    await page.keyboard.press(MOD + "+g");
    for (const key of ["ArrowRight", "ArrowRight", "ArrowRight"]) await page.keyboard.press(key);
    await page.waitForSelector(READY);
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
    await page.click(READY);
    await until("I will ring you tomorrow.");
    await page.keyboard.press("z");
    await until(WORDS.English);
  },
  async "a phrase gets one wording for each reason, and the list stays still"() {
    const { page, until } = await newPage();
    await page.keyboard.type("Mañana te llamo.");
    await until(WORDS.English);
    await page.keyboard.press(MOD + "+g");
    for (const key of ["ArrowRight", "ArrowRight", "Shift+ArrowRight", "Shift+ArrowRight"])
      await page.keyboard.press(key);
    const why = () => page.locator(".panel .why").allTextContents();
    // The reasons are there before the wordings.
    assert.deepEqual(await why(), ["More natural", "Shorter", "More formal", "More casual"]);
    await page.waitForFunction(() => document.querySelector(".panel [role=listbox]").ariaBusy === "false");
    assert.deepEqual(await why(), ["More natural", "Shorter", "More formal"]);
    assert.deepEqual(await page.locator(".panel li:first-child b").allTextContents(), ["give", "a call"]);

    const top = () => page.evaluate(() => document.querySelector(".panel").getBoundingClientRect().top);
    await page.waitForTimeout(250);
    const before = await top();
    for (const [n, text] of [
      [2, "I will call tomorrow."],
      [3, "I will contact you by telephone tomorrow, whenever it is most convenient for you and for everybody else."],
      [1, "I will give you a call tomorrow."],
    ]) {
      await page.hover(`.panel li:nth-child(${n})`);
      await until(text);
      assert.ok(Math.abs((await top()) - before) < 1, "The list moved");
    }
    await page.click("text=Keep yours");
    await until(WORDS.English);
    assert.equal(await page.locator(".panel").count(), 0);
  },
  async "the list is not dimmed with the sentences around it"() {
    const { page } = await newPage();
    await page.keyboard.insertText("Gracias. Nunca olvidaré todo lo que habéis hecho por nosotros este año.");
    await page.waitForFunction(() => document.querySelector(".out").textContent.startsWith("Thank you."));
    await page.keyboard.press(MOD + "+g");
    await page.waitForSelector(READY);
    const dimmed = await page.evaluate(() =>
      [...CSS.highlights.get("dim-result")].map((r) => [
        r.toString(),
        r.intersectsNode(document.querySelector(".panel")),
      ]),
    );
    assert.ok(dimmed.length >= 2 && dimmed.every(([text, list]) => text && !list), JSON.stringify(dimmed));
  },
  async "three versions, tried before one is used"() {
    const { page, until } = await newPage();
    await page.keyboard.type("Mañana te llamo.");
    await until(WORDS.English);
    await page.keyboard.press(MOD + "+r");
    await page.click("text=Three versions");
    await page.waitForSelector(".panel li:has-text('formal')");
    await page.keyboard.press("ArrowDown");
    await until("Expect my call tomorrow.");
    await page.click("text=Use it");
    await until("Expect my call tomorrow.");
    assert.equal(await page.locator(".panel").count(), 0);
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
    // In one go: after a pause in the middle, what is saved could be half of it.
    await page.keyboard.insertText("Mañana te llamo.");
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
  async "light unless the person wants it dark, and it stays"() {
    // As it was saved when the system decided for everybody.
    const { page } = await newPage({ theme: "system" }, { colorScheme: "dark" });
    const paper = () => page.evaluate(() => getComputedStyle(document.documentElement).backgroundColor);
    const [light, dark] = ["rgb(252, 252, 252)", "rgb(22, 22, 22)"];
    assert.equal(await paper(), light);
    await page.keyboard.press(MOD + "+d");
    assert.equal(await paper(), dark);
    await page.reload();
    await page.waitForSelector("[contenteditable]");
    assert.equal(await paper(), dark);
    await page.click("text=Settings");
    await page.click("[aria-label=Theme] >> text=Light");
    assert.equal(await paper(), light);
    await page.click("[aria-label=Theme] >> text=Like the system");
    assert.equal(await paper(), dark);
    await page.emulateMedia({ colorScheme: "light" });
    await page.waitForFunction((c) => getComputedStyle(document.documentElement).backgroundColor === c, light);
  },
  async "links open with their text"() {
    const { until, page } = await newPage({}, { url: `http://localhost:${PORT}/#q=Hola%20a%20todos&from=es&to=de` });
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
  async "the private copy: invitation, passkey, keys on the server, signing out and in"() {
    const token = randomBytes(32).toString("base64url");
    const hash = createHash("sha256").update(token).digest("base64url");
    process.env.INVITE = `${hash}.${Date.now() + 60_000}`;
    const home = `http://verso.localhost:${PORT}/`;
    // Passkeys need the focus, which the pages of the other tests take away.
    const alone = await launch();
    const { page, until, context, asked } = await newPage({ keys: {} }, { url: home, within: alone });
    const cdp = await context.newCDPSession(page);
    await cdp.send("WebAuthn.enable");
    await cdp.send("WebAuthn.addVirtualAuthenticator", {
      options: {
        protocol: "ctap2",
        transport: "internal",
        hasResidentKey: true,
        hasUserVerification: true,
        isUserVerified: true,
        automaticPresenceSimulation: true,
      },
    });
    const status = (text) =>
      page.waitForFunction((t) => document.querySelector("[role=status]")?.textContent.includes(t), text);
    const cookie = async () => (await context.cookies()).find((c) => c.name === "__Host-verso");

    // A stranger sees the door, and the server gives them nothing.
    await page.click("text=Sign in with your passkey");
    await status("No passkey was used");
    const code = () =>
      page.evaluate(() => fetch("/api/my?do=gemini", { method: "POST", body: "{}" }).then((r) => r.status));
    assert.equal(await code(), 401);

    const accept = async () => {
      await page.evaluate((hash) => (location.hash = hash), `invite=${token}`);
      await page.reload();
      await page.waitForFunction(() => !location.hash);
      await page.click("text=Create your passkey");
    };
    await accept();
    await page.waitForSelector("[contenteditable]");
    const days = ((await cookie()).expires - Date.now() / 1000) / 86400;
    // Brave shortens the 400 days to 180.
    assert.ok(days > 179, `signed in for ${days} days`);

    await page.keyboard.type("Mañana te llamo.");
    await until(WORDS.English);
    assert.equal(asked.length, 0);
    assert.ok(throughServer.length && throughServer.every(({ key }) => key === "server-stand-in"));

    // Raycast asks to come in, gets a code, and changes it for a token that opens the engines.
    const verifier = randomBytes(32).toString("base64url");
    const back = "raycast://oauth?package_name=Extension";
    const query = new URLSearchParams({
      code_challenge: createHash("sha256").update(verifier).digest("base64url"),
      state: "the-state",
      redirect_uri: back,
    });
    const asking = await context.newPage();
    await asking.goto(`${home}?${query}`);
    const [connected] = await Promise.all([
      asking.waitForResponse((r) => r.url().includes("do=connect")),
      asking.click("text=Allow"),
    ]);
    const { code: given } = await connected.json();
    await asking.waitForSelector("text=Raycast is connected");
    const token2 = await realFetch(`${home}api/my?do=token`, {
      method: "POST",
      body: JSON.stringify({ code: given, code_verifier: verifier, name: "Raycast" }),
    }).then((r) => r.json());
    const asApp = () =>
      realFetch(`${home}api/my?do=me`, { headers: { authorization: `Bearer ${token2.access_token}` } });
    assert.deepEqual(await (await asApp()).json(), { engines: ["gemini"] });
    // Without a screen, the browser takes no more clicks after it was sent to another app.
    await asking.evaluate(() => document.querySelector("button").click());
    await asking.waitForSelector("[contenteditable]");
    assert.equal(new URL(asking.url()).search, "");
    await asking.close();

    // The session is still there after closing the page, and starts again.
    await page.reload();
    await page.waitForSelector("[contenteditable]");
    await page.keyboard.press("Escape");
    await page.click("text=Settings");
    await page.waitForSelector("text=this session");
    await page.click("button >> text=Disconnect");
    await page.click("button >> text=Yes, disconnect it");
    await status("Disconnected");
    assert.equal((await asApp()).status, 401);
    await page.click("button >> text=Add a passkey");
    await status("already has a passkey");
    await page.click("button >> text=Sign out");
    await page.waitForSelector("text=This Verso is private.");
    assert.equal(await cookie(), undefined);
    assert.equal(await code(), 401);

    await page.click("text=Sign in with your passkey");
    await page.waitForSelector("text=Signing in");

    // The invitation worked once.
    await page.click("button >> text=Sign out");
    await accept();
    await status("no longer valid");
    await alone.close();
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
