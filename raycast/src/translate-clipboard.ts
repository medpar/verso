import { Clipboard, showHUD } from "@raycast/api";
import { translateNow } from "./lib/engines";
import { remember } from "./lib/history";
import { quietly } from "./lib/quietly";

export default () =>
  quietly(async () => {
    const text = await Clipboard.readText();
    if (!text?.trim()) throw new Error("There is no text on the clipboard");
    const said = await translateNow(text);
    await Clipboard.copy(said.text);
    await remember(said);
    const [first] = said.text.trim().split("\n");
    await showHUD(`Copied: ${first.length > 60 ? `${first.slice(0, 60)}…` : first}`);
  });
