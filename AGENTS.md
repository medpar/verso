# Verso, for agents working on the code

Verso is a translator that runs in the browser. It shows a draft from an on-device engine while the person types, and the best engine they have set up replaces it when they pause. It is a static page made with SolidJS, plus one small function that passes requests on to DeepL. There are no accounts and there is no database.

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
```

You need Node 22.12 or later, and Brave or Chrome for `e2e` and `shots`. Set `BROWSER` to use another Chromium. `npm run e2e -- word` runs only the tests with "word" in their name.

CI runs `check`, `build` and `e2e`. Vercel publishes the app and GitHub Pages publishes the website.

## Where things are

| Path                               | What it is                                                                                                 |
| ---------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `src/lib/translator.ts`            | The state of the page and the pipeline: detect, draft, final, other languages                              |
| `src/lib/engines`                  | One file per engine, and `index.ts`, the only door to them                                                 |
| `src/lib/device`                   | The on-device engine: Bergamot in a worker, Mozilla's models, language detection                           |
| `src/lib/assist.ts`                | What a language model does besides translating: other wordings, rewriting, explaining, meanings, dictation |
| `src/lib/documents.ts`, `image.ts` | Take the text out of a file, translate it, put it back                                                     |
| `src/lib/settings.ts`, `db.ts`     | Settings in localStorage, history in IndexedDB                                                             |
| `src/ui`                           | The interface. `actions.ts` lists every action once, with its shortcut                                     |
| `src/style.css`                    | The whole look. Colours are at the top                                                                     |
| `src/sw.js`                        | Makes the app open at once and without a connection                                                        |
| `api/deepl.ts`                     | Passes requests on to DeepL, which refuses calls from browsers. Keeps nothing                              |
| `site`                             | The website. `scripts/site.mjs` puts the diagrams and fonts in                                             |
| `test`                             | Unit tests, and `e2e.mjs` for the whole app                                                                |

## Rules for the code

**Engines**

- To add an engine, write its file in `engines/`, then add it to `EngineId`, `ENGINE_NAMES`, `translateWith`, `translateMany`, the default order in `settings.ts` and the text in `Settings.tsx`.
- Ask `turnedOn`, never `settings.keys`, before you send anything. An engine that is off gets nothing, not even a word to look up.
- When an engine fails, the next one continues. Throw an `EngineError` with the right `kind` and a sentence that says what to do.
- Every request takes the `AbortSignal` it is given. The next key press cancels the last request.
- Google without a key is an unofficial door that closes after too many requests. Keep its pause of 30 minutes after a refusal, and never call it from tests or scripts.
- The free plan of Gemini allows 15 requests a minute. A text costs two at most: its translation, and one for all the other languages. `limits.ts` counts them, and nothing automatic may use the last ones.
- `race.ts` starts the next engine when one fails or stays silent for 2.5 s. The on-device engine only steps in after a failure, because its draft is already on the page.
- Do not send Gemini an `Api-Revision` header: browsers then block the request.
- The free Cohere key allows 1,000 calls a month, so it only runs when asked.

**On-device models**

- The files are Mozilla's (MPL-2.0). They come from its public bucket through `/models`, which `vercel.json` and `vite.config.ts` pass on because the bucket sends no CORS header. If Verso gets many visitors, host a copy.
- Solid store arrays cannot go to a worker. Copy them first: `[...settings.languages]`.

**Interface**

- Everything works with the keyboard, on a screen 375 px wide, in the dark, and with reduced motion.
- A new action is one line in `ACTIONS`. It then has a shortcut, a place in the list of actions and a row in settings.
- Blue marks where the person is: the caret, the choice, what just changed. It is never decoration.
- No cards, boxes, pills, icons or shadows. Space and weight do that work.

**Style**

- Comments say why, not what. Names are short, plain English words.
- Text for people: short sentences, sentence case, no exclamation marks. Say what happened and what to do next.
- Never print, log or commit a key.
