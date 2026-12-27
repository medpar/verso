import { Action, Clipboard, Icon, PopToRootType, showHUD, showToast, Toast } from "@raycast/api";
import { remember } from "../lib/history";
import { settings } from "../lib/settings";
import type { Said } from "../lib/use-translations";

export const failed = (title: string, e: unknown) =>
  showToast({ style: Toast.Style.Failure, title, message: e instanceof Error ? e.message : String(e) });

/** Copy and paste, the one the person prefers first. `said` may still be on its way. */
export function Give({ said, pastes = settings.pastes }: { said: () => Promise<Said | undefined>; pastes?: boolean }) {
  const give = (paste: boolean) => async () => {
    const now = await said();
    if (!now) return;
    await remember(now);
    if (paste) return Clipboard.paste(now.text);
    await Clipboard.copy(now.text);
    await showHUD("Copied", { clearRootSearch: true, popToRootType: PopToRootType.Immediate });
  };
  const copy = <Action key="copy" title="Copy" icon={Icon.Clipboard} onAction={give(false)} />;
  const paste = <Action key="paste" title="Paste in the App" icon={Icon.Text} onAction={give(true)} />;
  return <>{pastes ? [paste, copy] : [copy, paste]}</>;
}

/** A text as it is, in a place that expects Markdown. */
export const plain = (text: string) =>
  text
    .replace(/[\\`*_{}[\]()#+\-!|<>~=]/g, "\\$&")
    .replace(/^(\d+)\./gm, "$1\\.")
    .replace(/\n/g, "  \n");

export const oneLine = (text: string) => text.trim().replace(/\s*\n\s*/g, " ");
