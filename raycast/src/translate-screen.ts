import { closeMainWindow, launchCommand, LaunchType } from "@raycast/api";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { readPicture } from "./lib/engines";
import { quietly } from "./lib/quietly";

const run = promisify(execFile);

export default async function Command() {
  await closeMainWindow();
  const folder = await mkdtemp(join(tmpdir(), "verso-"));
  try {
    const file = join(folder, "screen.jpg");
    await run("/usr/sbin/screencapture", ["-i", "-x", "-t", "jpg", file]);
    // Nothing there: the person pressed Escape.
    const picture = await readFile(file).catch(() => undefined);
    if (!picture) return;
    await quietly(async (toast) => {
      const blocks = await readPicture(picture.toString("base64"));
      if (!blocks.length) throw new Error("There is no text there");
      await toast.hide();
      await launchCommand({ name: "translate", type: LaunchType.UserInitiated, context: { blocks } });
    });
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}
