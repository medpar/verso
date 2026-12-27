import type { LaunchProps } from "@raycast/api";
import type { Block } from "./lib/engines";
import { Picture } from "./views/picture";
import { Translations } from "./views/translations";

type Props = LaunchProps<{ arguments: Arguments.Translate; launchContext: { blocks?: Block[] } }>;

export default function Command({ arguments: { text }, fallbackText, launchContext }: Props) {
  if (launchContext?.blocks) return <Picture blocks={launchContext.blocks} />;
  return <Translations typed={text || fallbackText || ""} />;
}
