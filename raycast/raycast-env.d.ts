/// <reference types="@raycast/api">

/* 🚧 🚧 🚧
 * This file is auto-generated from the extension's manifest.
 * Do not modify manually. Instead, update the `package.json` file.
 * 🚧 🚧 🚧 */

/* eslint-disable @typescript-eslint/ban-types */

type ExtensionPreferences = {
  /** Your Languages - Codes, separated by commas. Text in the first goes into the second, and everything else into the first. */
  "languages": string,
  /** Enter - What Enter does with a translation. Command and Enter does the other one. */
  "primary": "copy" | "paste",
  /** Tone - Tú or usted, du or Sie, tu or vous. */
  "tone": "auto" | "informal" | "formal",
  /** Instructions - What Gemini and DeepL should always do. */
  "instructions"?: string,
  /** Fixed Terms - Your terms and how to translate them. */
  "glossary"?: string,
  /** Engines - Ask DeepL as you type. */
  "deepl": boolean,
  /**  - Ask Gemini as you type. */
  "gemini": boolean,
  /**  - Ask Google as you type. */
  "google": boolean,
  /** More - Below the translation, once you stop typing. */
  "others": boolean,
  /** Gemini Model - Which Gemini to ask. */
  "geminiModel": "gemini-3.5-flash-lite" | "gemini-3.1-flash-lite" | "gemini-helium"
}

/** Preferences accessible in all the extension's commands */
declare type Preferences = ExtensionPreferences

declare namespace Preferences {
  /** Preferences accessible in the `translate` command */
  export type Translate = ExtensionPreferences & {}
  /** Preferences accessible in the `translate-selection` command */
  export type TranslateSelection = ExtensionPreferences & {}
  /** Preferences accessible in the `replace-selection` command */
  export type ReplaceSelection = ExtensionPreferences & {}
  /** Preferences accessible in the `rewrite-selection` command */
  export type RewriteSelection = ExtensionPreferences & {}
  /** Preferences accessible in the `translate-clipboard` command */
  export type TranslateClipboard = ExtensionPreferences & {}
  /** Preferences accessible in the `translate-screen` command */
  export type TranslateScreen = ExtensionPreferences & {}
  /** Preferences accessible in the `history` command */
  export type History = ExtensionPreferences & {}
  /** Preferences accessible in the `connect` command */
  export type Connect = ExtensionPreferences & {}
}

declare namespace Arguments {
  /** Arguments passed to the `translate` command */
  export type Translate = {
  /** Text */
  "text": string
}
  /** Arguments passed to the `translate-selection` command */
  export type TranslateSelection = {}
  /** Arguments passed to the `replace-selection` command */
  export type ReplaceSelection = {}
  /** Arguments passed to the `rewrite-selection` command */
  export type RewriteSelection = {}
  /** Arguments passed to the `translate-clipboard` command */
  export type TranslateClipboard = {}
  /** Arguments passed to the `translate-screen` command */
  export type TranslateScreen = {}
  /** Arguments passed to the `history` command */
  export type History = {}
  /** Arguments passed to the `connect` command */
  export type Connect = {
  /** Address */
  "address": string
}
}

