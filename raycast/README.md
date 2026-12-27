# Verso for Raycast

Translate without leaving what you are doing. Every engine of your own Verso answers at once, and Enter copies the best one.

It needs a [private copy of Verso](../README.md#a-private-copy-with-your-keys-in-it). Your keys stay on its server.

## Install

You need Node 22.12 or later and Raycast. In the folder of Verso:

```bash
npm install && cd raycast && npm install && npm run dev
```

When it says that the extension is ready, press Ctrl+C. It stays in Raycast.

Then open your Verso, go to **Settings**, and press **Connect Raycast**. You allow it once. To take it back, press **Disconnect** in the same place.

## Commands

| Command                                | What it does                                                                       |
| -------------------------------------- | ---------------------------------------------------------------------------------- |
| **Translate**                          | Type and see what each engine says, what a word can mean, and your other languages |
| **Translate Selection**                | The same for the text you have selected. Type a wish, such as "less formal"        |
| **Replace Selection with Translation** | Puts the translation in its place, without a window                                |
| **Rewrite Selection**                  | Fixes, shortens or changes your text in its own language                           |
| **Translate Clipboard**                | Translates what you copied and copies the result, without a window                 |
| **Translate Screen Area**              | Draw a rectangle and read what it says                                             |
| **Translation History**                | What you copied or pasted                                                          |

Give the ones you use most a hotkey in Raycast's settings. You can also choose **Translate** as a fallback command: then any text you write in Raycast is one Enter away from its translation.

## Keys

| Key                       | What it does              | Key                       | What it does                |
| ------------------------- | ------------------------- | ------------------------- | --------------------------- |
| <kbd>↵</kbd>              | Copy                      | <kbd>⌘</kbd> <kbd>↵</kbd> | Paste in the app            |
| <kbd>⌘</kbd> <kbd>T</kbd> | Into another language     | <kbd>⌘</kbd> <kbd>O</kbd> | Other ways to say it        |
| <kbd>⌘</kbd> <kbd>R</kbd> | Rewrite                   | <kbd>⌘</kbd> <kbd>E</kbd> | Explain                     |
| <kbd>⌘</kbd> <kbd>L</kbd> | Listen, and again to stop | <kbd>⌘</kbd> <kbd>B</kbd> | Translate it back           |
| <kbd>⌘</kbd> <kbd>M</kbd> | Ask Cohere too            | <kbd>⌘</kbd> <kbd>D</kbd> | Show or hide the whole text |

Your languages, your tone, your instructions, your terms, and whether Enter copies or pastes are in the preferences of the extension.
