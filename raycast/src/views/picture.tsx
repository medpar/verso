import { Action, ActionPanel, Icon, List } from "@raycast/api";
import { languageOf, targetFor, type Block } from "../lib/engines";
import { Give, oneLine, plain } from "./give";
import { Translations } from "./translations";

/** What a piece of the screen says: all of it first, then each block. */
export function Picture({ blocks }: { blocks: Block[] }) {
  const all: Block = {
    text: blocks.map((b) => b.text).join("\n"),
    translation: blocks.map((b) => b.translation).join("\n"),
  };
  const from = languageOf(all.text);
  const to = targetFor(from);
  const item = (block: Block, key: string, title = oneLine(block.translation)) => (
    <List.Item
      key={key}
      title={title}
      icon={key === "all" ? Icon.Document : undefined}
      detail={<List.Item.Detail markdown={`${plain(block.translation)}\n\n---\n\n${plain(block.text)}`} />}
      actions={
        <ActionPanel>
          <Give said={async () => ({ source: block.text, from, to, text: block.translation })} />
          <Action.Push
            title="See Every Engine"
            icon={Icon.Globe}
            shortcut={{ modifiers: ["cmd"], key: "t" }}
            target={<Translations given={block.text} />}
          />
        </ActionPanel>
      }
    />
  );
  return (
    <List isShowingDetail navigationTitle="From the Screen" searchBarPlaceholder="Find">
      {item(all, "all", blocks.length > 1 ? "All the text" : undefined)}
      {blocks.length > 1 && (
        <List.Section title="Parts">{blocks.map((block, i) => item(block, String(i)))}</List.Section>
      )}
    </List>
  );
}
