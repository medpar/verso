import { expect, test } from "vitest";
import { detect } from "../src/lib/device/detect";

const MINE = ["es", "en", "de", "fr"];

const SHORT: [string, string][] = [
  ["hello", "en"],
  ["butterfly", "en"],
  ["tomorrow", "en"],
  ["mariposa", "es"],
  ["mañana", "es"],
  ["banco", "es"],
  ["Schmetterling", "de"],
  ["Rechnung", "de"],
  ["papillon", "fr"],
  ["merci", "fr"],
  ["facture", "fr"],
  ["thank you", "en"],
  ["guten Morgen", "de"],
];

const LONGER: [string, string][] = [
  ["Ich rufe dich morgen an", "de"],
  ["No me importa que vengas tarde", "es"],
  ["Je t’appelle demain", "fr"],
  ["Come vuoi tu amore", "it"],
  ["Ti chiamo domani mattina", "it"],
  ["Obrigado pela ajuda", "pt"],
  ["Vou te ligar amanhã de manhã", "pt"],
  ["Ik bel je morgenochtend", "nl"],
  ["Jag ringer dig imorgon", "sv"],
  ["Zadzwonię do ciebie jutro", "pl"],
  ["Yarın seni arayacağım", "tr"],
  ["Я позвоню тебе завтра", "ru"],
  ["明日電話します", "ja"],
  ["I'll call you tomorrow and we'll sort it out", "en"],
  ["Mañana te llamo y vemos cómo sacar adelante el proyecto.", "es"],
];

test.each([...SHORT, ...LONGER])("%s is %s", (text, language) => {
  expect(detect(text, MINE)).toBe(language);
});

test("keeps the regional variant the person uses", () => {
  expect(detect("tomorrow morning", ["es", "en-US"])).toBe("en-US");
});

test("numbers and signs are no language", () => {
  expect(detect("123 …", MINE)).toBeUndefined();
});
