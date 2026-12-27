import { launchCommand, LaunchType, showToast, Toast } from "@raycast/api";
import { openDoor } from "./server";

/** Runs a command without a window: a word while it works, and what went wrong if it does. */
export async function quietly(run: (toast: Toast) => Promise<void>): Promise<void> {
  if (!(await openDoor())) return launchCommand({ name: "connect", type: LaunchType.UserInitiated });
  const toast = await showToast({ style: Toast.Style.Animated, title: "Translating" });
  try {
    await run(toast);
  } catch (e) {
    toast.style = Toast.Style.Failure;
    toast.title = e instanceof Error ? e.message : String(e);
  }
}
