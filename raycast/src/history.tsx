import { Action, ActionPanel, Alert, confirmAlert, Icon, Keyboard, List } from "@raycast/api";
import { useEffect, useState } from "react";
import { languageName, shortName } from "../../src/lib/languages";
import { forget, forgetAll, readHistory, type Entry } from "./lib/history";
import { Give, oneLine, plain } from "./views/give";
import { Translations } from "./views/translations";

export default function Command() {
  const [entries, setEntries] = useState<Entry[]>();
  const [detail, setDetail] = useState(false);
  const load = () => readHistory().then(setEntries);
  useEffect(() => void load(), []);
  const clear = async () => {
    const sure = await confirmAlert({
      title: "Delete the whole history?",
      message: "It cannot be undone.",
      primaryAction: { title: "Delete", style: Alert.ActionStyle.Destructive },
    });
    if (sure) await forgetAll().then(load);
  };
  return (
    <List isLoading={!entries} isShowingDetail={detail} searchBarPlaceholder="Find in both languages">
      <List.EmptyView icon="icon.png" title="Nothing yet" description="What you copy or paste is kept here." />
      {entries?.map((entry) => (
        <List.Item
          key={entry.at}
          title={oneLine(entry.text)}
          subtitle={detail ? undefined : oneLine(entry.source)}
          keywords={[...entry.source.split(/\s+/), languageName(entry.to), languageName(entry.from)].slice(0, 60)}
          accessories={detail ? [] : [{ text: shortName(entry.to) }, { date: new Date(entry.at) }]}
          detail={<List.Item.Detail markdown={`${plain(entry.text)}\n\n---\n\n${plain(entry.source)}`} />}
          actions={
            <ActionPanel>
              <Give said={async () => entry} />
              <Action.Push
                title="Translate Again"
                icon={Icon.Globe}
                shortcut={{ modifiers: ["cmd"], key: "t" }}
                target={<Translations given={entry.source} into={entry.to} />}
              />
              <Action
                title="Show or Hide the Whole Text"
                icon={Icon.AppWindowSidebarRight}
                shortcut={{ modifiers: ["cmd"], key: "d" }}
                onAction={() => setDetail(!detail)}
              />
              <ActionPanel.Section>
                <Action
                  title="Delete"
                  icon={Icon.Trash}
                  style={Action.Style.Destructive}
                  shortcut={Keyboard.Shortcut.Common.Remove}
                  onAction={() => forget(entry).then(load)}
                />
                <Action
                  title="Delete All"
                  icon={Icon.Trash}
                  style={Action.Style.Destructive}
                  shortcut={Keyboard.Shortcut.Common.RemoveAll}
                  onAction={clear}
                />
              </ActionPanel.Section>
            </ActionPanel>
          }
        />
      ))}
    </List>
  );
}
