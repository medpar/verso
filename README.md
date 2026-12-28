<div align="center">

<img src="site/img/icon.svg" width="88" alt="">

<h1 align="center">Verso</h1>

**The translator that keeps up with your typing.**
<br>
You write on one side, and the other side is already there.<br>Free, in your browser, without an account.

[![CI](https://github.com/medpar/verso/actions/workflows/ci.yml/badge.svg)](https://github.com/medpar/verso/actions/workflows/ci.yml)
![254 languages](https://img.shields.io/badge/languages-254-1a1a1a)
![40 KB](https://img.shields.io/badge/first_load-40_KB-1a1a1a)
![Works offline](https://img.shields.io/badge/works-offline-00b4f0)

[Open Verso](https://verso-translate.vercel.app/) &nbsp; [Website](https://medpar.github.io/verso/) &nbsp; [Get started](#get-started) &nbsp; [How it works](#how-it-works)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="site/img/app-dark.webp">
  <img src="site/img/app.webp" width="900" alt="A message in Spanish on the left and its English translation on the right, with German and French below.">
</picture>

</div>

## Why Verso

- **No waiting.** A small engine on your own computer translates each word as you finish it. When you pause, the best engine you have set up improves the text.
- **Write, press Enter, paste.** Enter copies the translation. If you press it too early, Verso waits for the final text and copies that.
- **Say it your way.** Click any word or phrase to see other ways to say it, and the sentence around it adapts. Or ask for "less formal" in your own words.
- **Five engines, one page.** Gemini, DeepL, Google, Cohere and one that works offline. When one fails, the next continues.
- **Pictures and documents.** Drop a photo, a Word file, a spreadsheet, a PDF or subtitles, and get it back in the other language.
- **Yours.** No account and no database. Your history, your keys and your settings stay in your browser.

## Get started

1. **[Open Verso](https://verso-translate.vercel.app/)** and type. It already works.
2. **Add a free [Gemini key](https://aistudio.google.com/apikey)** in Settings for the best results. It also brings other wordings, rewriting, explanations and meanings.
3. **Install it** from your browser's menu to have it in its own window.

## A look inside

**Another word, perhaps?** Choose with the mouse, or press <kbd>G</kbd> and use the arrows.

<img src="site/img/options.webp" width="900" alt="A word of the translation is underlined, with other ways to say it in a list below the line.">

**Not every bank holds money.** A single word shows what it can mean. With a Gemini key, each meaning comes with an example.

<img src="site/img/word.webp" width="900" alt="The Spanish word banco with its meanings in English, each with an example.">

**The text in your photo, translated in its place.**

<img src="site/img/picture.webp" width="900" alt="A yellow sign in Spanish next to the same sign with its text in English.">

## Everything it does

|                      |                                                                                                                                                   |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Translate**        | 254 languages, detected as you type. See the other languages you use at the same time                                                             |
| **Refine**           | Other wordings for a word, a phrase or a paragraph. Three more versions of the whole text. Shorter, simpler, more formal, or your own instruction |
| **Understand**       | Meanings with examples, explanations, questions about the translation, and the text translated back to check it                                   |
| **Compare**          | What every engine says, side by side                                                                                                              |
| **Files**            | Word, PowerPoint, Excel, PDF, web pages, Markdown, text, CSV, JSON, SRT and VTT subtitles, and pictures                                           |
| **Speak and listen** | Dictate your text, and listen to either side at normal or slow speed                                                                              |
| **Remember**         | History with search, saved translations, and a copy you can take to another browser                                                               |
| **Your style**       | Tone, standing instructions such as "British English", and fixed translations for your terms                                                      |

## Hands on the keyboard

Every action has one letter. While you write, hold <kbd>Control</kbd> on a Mac or <kbd>Alt</kbd> elsewhere. Outside the text, press the letter alone. You can change all of them in Settings.

| Key              | What it does            | Key                          | What it does        |
| ---------------- | ----------------------- | ---------------------------- | ------------------- |
| <kbd>Enter</kbd> | Copy the translation    | <kbd>1</kbd> to <kbd>9</kbd> | Choose the language |
| <kbd>Tab</kbd>   | Write in the other text | <kbd>X</kbd>                 | Swap sides          |
| <kbd>G</kbd>     | Go to the words         | <kbd>Esc</kbd>               | Clear               |
| <kbd>R</kbd>     | Rewrite                 | <kbd>L</kbd>                 | Listen              |
| <kbd>Q</kbd>     | Explain                 | <kbd>S</kbd>                 | Save                |
| <kbd>M</kbd>     | Compare engines         | <kbd>Y</kbd>                 | History             |
| <kbd>O</kbd>     | Open a file             | <kbd>D</kbd>                 | Light or dark       |
| <kbd>⌘K</kbd>    | Everything else         |                              |                     |

## How it works

<img src="site/img/speed.svg" width="900" alt="After the last key, a draft from this device appears first, and the best engine replaces it after a pause.">

<sub>The draft takes 2 to 45 ms for each finished word, measured from Spanish to English in Brave on a Mac, with the model already loaded. The first translation after opening the page takes 0.8 s. Gemini then answered in 0.4 to 1.3 s on its free plan.</sub>

<img src="site/img/privacy.svg" width="900" alt="Your browser holds the on-device engine, your history, your settings and your keys. Text goes straight to Gemini, Google and Cohere, and to DeepL through a relay that keeps nothing.">

DeepL does not accept requests from web pages, so those pass through a small function that keeps nothing. With every online engine off, your text stays on your computer. Dictation and some voices use your browser's own service.

## The engines

|                    | Good for                                                                                       | What it needs                                                          |
| ------------------ | ---------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| **Gemini**         | Context, tone and your instructions. Also does the rewriting, meanings, pictures and dictation | A free key. Verso stays under its 15 requests a minute                 |
| **DeepL**          | Natural European languages                                                                     | A key. The free one covers 500,000 characters or more a month          |
| **Google**         | Every language                                                                                 | Nothing. It pauses when used a lot, and a Google Cloud key avoids that |
| **Cohere**         | Command A Translate, a model made only for translation                                         | A key. The free one allows 1,000 calls a month                         |
| **On this device** | Drafts, no connection, private text                                                            | Nothing. About 26 MB per direction, once                               |

Using Google without a key relies on an unofficial service that Google may change at any time.

## Run your own

You need Node 22.12 or later.

```bash
git clone https://github.com/medpar/verso && cd verso
```

```bash
npm install && npm run dev
```

Open <http://localhost:5180>. To publish it, run `vercel` in the folder. There is nothing to configure.

### A private copy, with your keys in it

Put Verso at an address of your own and it opens with your passkey: Touch ID, your phone or a password manager. Your keys stay on the server, so every device you sign in on has all the engines, and nobody else can use them. You sign in once, and each visit renews the session.

```bash
cp .env.private.example .env.private   # your address, and where 1Password has your keys
npm run private -- keys                # publishes it on Cloudflare
npm run invite                         # opens a link to create your first passkey
```

It adds about 30 ms to each translation. [AGENTS.md](AGENTS.md#the-private-copy) explains how to set it up.

### In Raycast

With a private copy, you can also translate from anywhere on your Mac: as you type, in place of the text you have selected, or from a piece of the screen. [Set up the extension](raycast/README.md).

[AGENTS.md](AGENTS.md) explains the code to people and to AI agents.

---

<sub>On-device models by [Mozilla](https://github.com/mozilla/translations) (MPL-2.0), running on [Bergamot](https://github.com/browsermt/bergamot-translator). Set in [iA Writer Quattro](https://github.com/iaolo/iA-Fonts) (SIL OFL). Word meanings without a key come from Wiktionary.</sub>
