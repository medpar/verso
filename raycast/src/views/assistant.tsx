import { Action, ActionPanel, Detail, Icon, List } from "@raycast/api";
import { useEffect, useState } from "react";
import { languageName, shortName } from "../../../src/lib/languages";
import { explainPrompt, REWRITES, rewritePrompt, waysPrompt } from "../../../src/lib/prompts";
import { assist, assistList } from "../lib/engines";
import { person } from "../lib/settings";
import type { Said } from "../lib/use-translations";
import { failed, Give, oneLine, plain } from "./give";

type Way = { text: string; note?: string };

/** The whole text said in other ways. */
export function Ways({ said }: { said: Said }) {
  const [ways, setWays] = useState<Way[]>([]);
  const [busy, setBusy] = useState(true);
  useEffect(() => {
    const abort = new AbortController();
    assistList<Way>(waysPrompt(said, said.text, person), setWays, abort.signal)
      .catch((e) => void (abort.signal.aborted || failed("No other ways this time", e)))
      .finally(() => setBusy(false));
    return () => abort.abort();
  }, []);
  return (
    <List isLoading={busy} isShowingDetail navigationTitle="Other Ways to Say It" searchBarPlaceholder="Find">
      {[{ text: said.text, note: "now" }, ...ways.filter((way) => way.text !== said.text)].map((way, i) => (
        <List.Item
          key={i}
          title={oneLine(way.text)}
          detail={
            <List.Item.Detail
              markdown={plain(way.text)}
              metadata={
                way.note && (
                  <List.Item.Detail.Metadata>
                    <List.Item.Detail.Metadata.Label title="What is different" text={way.note} />
                  </List.Item.Detail.Metadata>
                )
              }
            />
          }
          actions={
            <ActionPanel>
              <Give said={async () => ({ ...said, text: way.text })} />
            </ActionPanel>
          }
        />
      ))}
    </List>
  );
}

type RewriteProps = {
  text: string;
  language: string;
  /** What it was translated from, to keep the meaning. */
  original?: string;
  /** Enter puts it in the place of the selection. */
  pastes?: boolean;
};

/** Ways to change a text in its own language. What is typed is a wish of the person's own. */
export function Rewrite(props: RewriteProps) {
  const [wish, setWish] = useState("");
  const typed = wish.trim();
  const listed = Object.entries(REWRITES).filter(([, [title]]) => title.toLowerCase().includes(typed.toLowerCase()));
  const items: [string, readonly [string, string]][] = [
    ...listed,
    ...(typed ? [["wish", [typed, `Do what the person wishes: ${typed}`]] as [string, [string, string]]] : []),
  ];
  return (
    <List
      navigationTitle={`Rewrite in ${shortName(props.language)}`}
      searchBarPlaceholder="Or say it yourself, such as for a friend"
      searchText={wish}
      onSearchTextChange={setWish}
      filtering={false}
    >
      {items.map(([id, [title, how]]) => (
        <List.Item
          key={id}
          title={title}
          subtitle={id === "wish" ? "In your own words" : undefined}
          icon={id === "wish" ? Icon.SpeechBubble : Icon.Pencil}
          actions={
            <ActionPanel>
              <Action.Push
                title="Rewrite"
                icon={Icon.Pencil}
                target={<Rewritten {...props} title={title} how={how} />}
              />
            </ActionPanel>
          }
        />
      ))}
    </List>
  );
}

function Rewritten({ text, language, original, pastes, title, how }: RewriteProps & { title: string; how: string }) {
  const [now, setNow] = useState("");
  const [done, setDone] = useState(false);
  useEffect(() => {
    const abort = new AbortController();
    const { signal } = abort;
    assist(rewritePrompt(text, language, how, original, person), { signal, onPartial: setNow })
      .then((all) => setNow(all.trim()))
      .catch((e) => void (signal.aborted || failed("Could not rewrite it", e)))
      .finally(() => setDone(true));
    return () => abort.abort();
  }, []);
  const said: Said = { source: text, from: language, to: language, text: now };
  return (
    <Detail
      isLoading={!done}
      navigationTitle={title}
      markdown={plain(now)}
      actions={
        done && now ? (
          <ActionPanel>
            <Give said={async () => said} pastes={pastes} />
            <Action.Push
              title="Rewrite Again"
              icon={Icon.Pencil}
              shortcut={{ modifiers: ["cmd"], key: "r" }}
              target={<Rewrite text={now} language={language} original={original} pastes={pastes} />}
            />
          </ActionPanel>
        ) : undefined
      }
    />
  );
}

export function Explain({ said }: { said: Said }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(true);
  useEffect(() => {
    const abort = new AbortController();
    const { signal } = abort;
    assist(explainPrompt(said, said.text, "", [], person), { signal, onPartial: setText })
      .then(setText)
      .catch((e) => void (signal.aborted || failed("Could not explain it", e)))
      .finally(() => setBusy(false));
    return () => abort.abort();
  }, []);
  return (
    <Detail
      isLoading={busy}
      navigationTitle="Explanation"
      markdown={`**${plain(said.source)}**\n\n**${plain(said.text)}**\n\n${plain(text)}`}
      metadata={
        <Detail.Metadata>
          <Detail.Metadata.Label title="From" text={languageName(said.from)} />
          <Detail.Metadata.Label title="Into" text={languageName(said.to)} />
        </Detail.Metadata>
      }
      actions={
        <ActionPanel>
          <Action.CopyToClipboard title="Copy Explanation" content={text} />
        </ActionPanel>
      }
    />
  );
}
