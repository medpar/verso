# Verso, for agents working on the code

Verso is a translator that runs in the browser. It shows a draft from an on-device engine while the person types, and the best engine they have set up replaces it when they pause. It is a static page made with SolidJS, plus one small function that passes requests on to DeepL. There are no accounts and there is no database.

The same app is published twice, and there is an extension for Raycast:

| What         | Where                                           | Keys                                                               |
| ------------ | ----------------------------------------------- | ------------------------------------------------------------------ |
| Public copy  | <https://verso-translate.vercel.app>, on Vercel | People bring their own, and they stay in their browser             |
| Private copy | An address of the owner's, on Cloudflare        | The owner's, on the server, for whoever signs in with a passkey    |
| `raycast/`   | The owner's Mac                                 | None. It uses the private copy with a token that can be taken away |

This repository is public. The address of the private copy, the names of the items in 1Password and anything else about the owner stay in `.env.private`, which git ignores.

## What matters most, in this order

1. **From the intention to the translation in no time.** Every feature is judged by how many keys and milliseconds it adds. Nothing may delay typing or the first draft.
2. **Nothing in the way.** Text on a page, in the manner of iA Writer. One typeface, one blue. An element that does not earn its place goes.
3. **What people write is theirs.** Text goes only to engines that are on. Keys, history and settings stay in the browser. Nothing is logged or measured.
4. **Stay light.** The first load is about 40 KB of code. Engines, documents and images load when they are first used.

## Commands

```bash
npm run dev      # http://localhost:5180, with the DeepL function and the model files
npm run check    # types, formatting and unit tests
npm run build    # the app in dist/, the website in dist/about/
npm run e2e      # the built app in a real browser, with a stand-in for Gemini. Build first
npm run shots    # new pictures for the website and the README. Needs GEMINI_API_KEY and calls Gemini
npm run models   # refreshes the list of on-device models from Mozilla

vercel deploy --prod   # publishes the public copy
npm run private        # publishes the private copy, with the `cf` command line. With `-- keys`, also the keys from 1Password
npm run invite         # opens a link that creates one passkey for the private copy. With `-- copy`, on the clipboard

cd raycast && npm run dev     # puts the extension in Raycast. It stays there after Ctrl+C
cd raycast && npm run check   # its types and its build
```

You need Node 22.12 or later, and Brave or Chrome for `e2e` and `shots`. Set `BROWSER` to use another Chromium. `npm run e2e -- word` runs only the tests with "word" in their name, and with another `PORT` two can run at once.

CI runs `check`, `build` and `e2e`, and GitHub Pages publishes the website. The two copies of the app are published by hand: publish both.

## Where things are

| Path                               | What it is                                                                                               |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `src/lib/translator.ts`            | The state of the page and the pipeline: detect, draft, final, other languages                            |
| `src/lib/engines`                  | One file per engine, and `index.ts`, the only door to them                                               |
| `src/lib/device`                   | The on-device engine: Bergamot in a worker, Mozilla's models, language detection                         |
| `src/lib/engines/door.ts`          | The way to a server that has keys, when there is none here                                               |
| `src/lib/prompts.ts`               | What Verso asks of a language model besides translating                                                  |
| `src/lib/assist.ts`                | The same with the person's settings: other wordings, rewriting, explaining, meanings, dictation          |
| `src/lib/documents.ts`, `image.ts` | Take the text out of a file, translate it, put it back                                                   |
| `src/lib/settings.ts`, `db.ts`     | Settings in localStorage, history in IndexedDB                                                           |
| `src/ui`                           | The interface. `actions.ts` lists every action once, with its shortcut                                   |
| `src/style.css`                    | The whole look. Colours are at the top                                                                   |
| `src/sw.js`                        | Makes the app open at once and without a connection                                                      |
| `api/deepl.ts`                     | Passes requests on to DeepL, which refuses calls from browsers. Keeps nothing                            |
| `server`                           | The private copy: `login.ts` for passkeys and sessions, `my.ts` for the keys, `worker.ts` for Cloudflare |
| `src/lib/account.ts`               | The browser's side of the private copy                                                                   |
| `raycast`                          | The extension. `src/lib` is the logic, `src/views` the lists, and one file per command                   |
| `site`                             | The website. `scripts/site.mjs` puts the diagrams and fonts in                                           |
| `test`                             | Unit tests, and `e2e.mjs` for the whole app                                                              |

## Rules for the code

### Engines

- To add an engine, write its file in `engines/`, then add it to `EngineId`, `ENGINE_NAMES`, `translateWith`, `translateMany`, the default order in `settings.ts` and the text in `Settings.tsx`.
- Ask `turnedOn`, never `settings.keys`, before you send anything. An engine that is off gets nothing, not even a word to look up.
- When an engine fails, the next one continues. Throw an `EngineError` with the right `kind` and a sentence that says what to do.
- Every request takes the `AbortSignal` it is given. The next key press cancels the last request.
- Google without a key is an unofficial door that closes after too many requests. Keep its pause of 30 minutes after a refusal, and never call it from tests or scripts.
- The free plan of Gemini allows 15 requests a minute. A text costs two at most: its translation, and one for all the other languages. `limits.ts` counts them, and nothing automatic may use the last ones.
- `race.ts` starts the next engine when one fails or stays silent for 2.5 s. The on-device engine only steps in after a failure, because its draft is already on the page.
- Do not send Gemini an `Api-Revision` header: browsers then block the request.
- The free Cohere key allows 1,000 calls a month, so it only runs when asked.

### The private copy

- `isPrivate` in `account.ts` decides by address. In development it is <http://verso.localhost:5180>, and the public one is <http://localhost:5180>. Start `npm run dev` with an `INVITE` to create a passkey there; it lasts until the server stops.
- Its address and where the keys are come from `.env.private`: copy `.env.private.example`. Run `npm run private -- keys` the first time and after changing a key.
- An engine with no key in settings goes through `/api/my?do=<engine>` when `serverHas` it. A key written in settings wins and goes straight to the engine.
- Nothing in `/api/my` may use a key before `owner()` or `app()` has said who is there. Keys never go to the browser, a log or an error message.
- The session is a signed cookie that scripts cannot read. It has no end on the server. Browsers delete cookies after 400 days, and Brave after 180, so every visit renews it. Do not add a shorter life: nobody should have to sign in twice on the same device.
- Removing a passkey ends its sessions within five minutes. A new `SESSION_SECRET` ends them all.
- Passkeys belong to the address. If it changes, everybody needs a new invitation.
- An invitation is a random token in a link. The server only has its hash and its end, in `INVITE`, and it works once within a day. Lost every passkey: run `npm run invite`.
- `SESSION_SECRET`, `INVITE` and the keys are secrets of the Worker `verso`. Passkeys are in the Durable Object `Keep`, only their public halves.
- With a Google Cloud key, Google charges after 500,000 characters a month. `my.ts` counts them and stops at 490,000, and the other engines go on.
- An app connects like in OAuth with PKCE: it opens the page with a challenge, the person presses Allow (`Connect.tsx`), and the app changes the code for a token. The token opens the engines and nothing else, and "Disconnect" in settings ends it within five minutes. A code only goes to the addresses in `RAYCAST` in `account.ts`.

### The Raycast extension

- It imports the engines, the prompts and the language detection from `../src/lib`, so run `npm install` in both folders. What it imports must not touch the page, `settings.ts` or `localStorage`.
- The first row must not change once it is there, because Enter may already be on its way. New wordings go below.
- Enter right after the last key waits for the translation of that text, and never copies the one before. `current` in `use-translations.ts` does it.
- It asks DeepL, Gemini and Google at once after a pause of 250 ms. Cohere only runs when asked.

### On-device models

- The files are Mozilla's (MPL-2.0). They come from its public bucket through `/models`, which `vercel.json` and `vite.config.ts` pass on because the bucket sends no CORS header. If Verso gets many visitors, host a copy.
- Solid store arrays cannot go to a worker. Copy them first: `[...settings.languages]`.

### Interface

- Everything works with the keyboard, on a screen 375 px wide, in the dark, and with reduced motion.
- The page is light unless the person chooses otherwise. `paint` in `index.html` applies it before the first paint.
- The page opens from the cache, so a new version shows the next time. `updates.ts` loads it by itself while the page is hidden and empty, and otherwise offers it at the foot.
- Tab moves the cursor to the other text. The columns stay where they are and change parts: `crossed` in `translator.ts` says that the person writes in the second one.
- Every list of wordings reads the same way: why on the left, what on the right, and only the words that change stand out. `Panel` and `Choices` in `panels.tsx` do it. Pointing at a row or using the arrows shows it in the text.
- Rows of a list never move. What is on its way has its place from the start (a choice without `run`), and `measure` in `Output.tsx` leaves room for the longest wording.
- A phrase of three words or more gets one wording for each of the `REASONS` in `prompts.ts`. A word gets up to six, each with a note.
- A new action is one line in `ACTIONS`. It then has a shortcut, a place in the list of actions and a row in settings.
- Blue marks where the person is: the caret, the choice, what just changed. It is never decoration.
- No cards, boxes, pills, icons or shadows. Space and weight do that work.

### Style

- Comments say why, not what. Names are short, plain English words.
- Text for people: short sentences, sentence case, no exclamation marks. Say what happened and what to do next.
- Never print, log or commit a key.
