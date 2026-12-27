import { execFile, spawn, type ChildProcess } from "node:child_process";
import { promisify } from "node:util";
import { bcp47 } from "../../../src/lib/languages";

let speaking: ChildProcess | undefined;

/** Reads a text aloud with a voice of the Mac in its language. Asked again meanwhile, it stops. */
export async function listen(text: string, language: string): Promise<void> {
  if (speaking) return void speaking.kill();
  const { stdout } = await promisify(execFile)("/usr/bin/say", ["-v", "?"]);
  // "Mónica              es_ES    # ¡Hola! Me llamo Mónica."
  const voices = [...stdout.matchAll(/^(.+?)\s{2,}(\w+)_(\w+)\s+#/gm)].map(([, name, code, region]) => ({
    name,
    code: `${code}-${region}`,
  }));
  const wanted = bcp47(language);
  const home = { en: "en-US", es: "es-ES", de: "de-DE", fr: "fr-FR", "pt-BR": "pt-BR" }[wanted] ?? wanted;
  const able = voices
    .filter((v) => v.code === home)
    .concat(voices.filter((v) => v.code.startsWith(wanted.slice(0, 2))));
  // Better ones the person has downloaded, then the usual one. Others sing, whisper or speak every language badly.
  const usual = ["Samantha", "Mónica", "Anna", "Thomas", "Daniel", "Paulina", "Amélie", "Alice", "Luciana", "Joana"];
  const voice =
    able.find((v) => /Premium|Enhanced/.test(v.name)) ??
    able.find((v) => usual.includes(v.name)) ??
    able.find((v) => !v.name.includes("(")) ??
    able[0];
  if (!voice) throw new Error("This Mac has no voice for this language");
  const child = spawn("/usr/bin/say", ["-v", voice.name, "-f", "-"], { stdio: ["pipe", "ignore", "ignore"] });
  speaking = child;
  child.once("close", () => (speaking = undefined));
  child.stdin.end(text);
}
