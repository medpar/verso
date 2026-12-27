import { Clipboard, getSelectedText } from "@raycast/api";
import { translateNow } from "./lib/engines";
import { remember } from "./lib/history";
import { quietly } from "./lib/quietly";

export default () =>
  quietly(async (toast) => {
    const text = await getSelectedText().catch(() => "");
    if (!text.trim()) throw new Error("Select some text first");
    const said = await translateNow(text);
    await Clipboard.paste(said.text);
    await toast.hide();
    await remember(said);
  });
