import { baseCode, languageName } from "../languages";

/** Mozilla's names for languages. One model reads Bosnian, Croatian and Serbian; there is one for each to write them. */
const NAMES: Record<string, string> = { "zh-CN": "zh", "zh-TW": "zh_hant", iw: "he", no: "nb" };
const READ: Record<string, string> = { bs: "hbs", hr: "hbs", sr: "hbs" };

export const targetCode = (code: string) => NAMES[code] ?? baseCode(code);
export const sourceCode = (code: string) => READ[baseCode(code)] ?? targetCode(code);

/** The downloads a direction needs: one, or two through English. */
export function pairsFor(from: string, to: string): string[] {
  const [a, b] = [sourceCode(from), targetCode(to)];
  return a === "en" || b === "en" ? [`${a}-${b}`] : [`${a}-en`, `en-${b}`];
}

export function pairName(pair: string): string {
  const [a, b] = pair.split("-");
  const name = (code: string) =>
    ({ zh: "Chinese", zh_hant: "Traditional Chinese", hbs: "Serbo-Croatian", he: "Hebrew", nb: "Norwegian" })[code] ??
    languageName(code);
  return `${name(a)} to ${name(b)}`;
}
