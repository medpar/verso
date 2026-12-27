import { Action, ActionPanel, Clipboard, Icon, List } from "@raycast/api";
import { useEffect, useRef, useState } from "react";
import { bcp47, LANGUAGES, languageName, shortName } from "../../../src/lib/languages";
import { NAMES, translate } from "../lib/engines";
import { readHistory, type Entry } from "../lib/history";
import type { Server } from "../lib/server";
import { settings } from "../lib/settings";
import { listen } from "../lib/speech";
import { useTranslations, type Said } from "../lib/use-translations";
import { Explain, Rewrite, Ways } from "./assistant";
import { Connect, useServer } from "./connect";
import { failed, Give, oneLine, plain } from "./give";

type Props = {
  /** A text to translate that is not typed here. The search bar then takes a wish about it. */
  given?: string;
  /** What the search bar starts with. */
  typed?: string;
  into?: string;
};

const AUTOMATIC = "auto";
const rest = Object.keys(LANGUAGES).filter((code) => !settings.languages.includes(code));
const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`;

export function Translations({ given, typed: start = "", into }: Props) {
  const { server, reload } = useServer();
  const [typed, setTyped] = useState(start);
  const [target, setTarget] = useState(into);
  const [everyone, setEveryone] = useState(false);
  const [detail, setDetail] = useState<boolean>();
  const source = given ?? typed;
  const written = useRef(source);
  const write = (text: string) => {
    if (given === undefined) written.current = text;
    setTyped(text);
  };
  const now = useTranslations({ source, target, everyone, ready: !!server, typing: given === undefined });
  const wished = useWish(given && server ? typed.trim() : "", { source, from: now.from, to: now.to });

  if (server === null) return <Connect onDone={reload} />;

  const long = detail ?? (source.length > 90 || source.includes("\n"));
  const actions = (said: () => Promise<Said | undefined>, shown: Said) => (
    <Actions
      said={said}
      shown={shown}
      server={server}
      onTarget={setTarget}
      onEveryone={everyone ? undefined : () => setEveryone(true)}
      onDetail={() => setDetail(!long)}
    />
  );
  const about = now.about ?? { source, from: now.from, to: now.to };
  const item = (id: string, text: string, notes: string[], said: () => Promise<Said | undefined>, to = about.to) => (
    <List.Item
      key={id}
      id={id}
      title={oneLine(text)}
      accessories={long ? [] : notes.map((note) => ({ text: note }))}
      detail={
        <List.Item.Detail
          markdown={given ? `${plain(text)}\n\n---\n\n${plain(source)}` : plain(text)}
          metadata={
            <List.Item.Detail.Metadata>
              <List.Item.Detail.Metadata.Label title="Into" text={languageName(to)} />
              {notes.length > 0 && <List.Item.Detail.Metadata.Label title="By" text={notes.join(", ")} />}
            </List.Item.Detail.Metadata>
          }
        />
      }
      actions={actions(said, { ...about, to, text })}
    />
  );

  return (
    <List
      isLoading={server === undefined || now.busy || wished.busy}
      isShowingDetail={long && now.rows.length > 0}
      filtering={false}
      searchText={typed}
      onSearchTextChange={write}
      searchBarPlaceholder={given ? "Say how you want it, such as less formal" : "Text in any language"}
      searchBarAccessory={
        <List.Dropdown
          tooltip="Translate into"
          value={target ?? AUTOMATIC}
          onChange={(code) => setTarget(code === AUTOMATIC ? undefined : code)}
        >
          <List.Dropdown.Item title="Automatic" value={AUTOMATIC} />
          <List.Dropdown.Section title="Your languages">
            {settings.languages.map((code) => (
              <List.Dropdown.Item key={code} title={languageName(code)} value={code} />
            ))}
          </List.Dropdown.Section>
          <List.Dropdown.Section title="All languages">
            {rest.map((code) => (
              <List.Dropdown.Item key={code} title={languageName(code)} value={code} />
            ))}
          </List.Dropdown.Section>
        </List.Dropdown>
      }
    >
      {!source.trim() && <Beginning />}
      {source.trim() && now.problem && !now.rows.length && (
        <List.EmptyView icon={Icon.Warning} title="No translation" description={now.problem} />
      )}
      {source.trim() && !now.problem && !now.rows.length && (
        <List.EmptyView icon="icon.png" title={`${shortName(now.from)} into ${shortName(now.to)}`} />
      )}
      {wished.text && (
        <List.Section title="As you asked">
          {item("wish", wished.text, ["Gemini"], async () => ({ ...about, text: wished.text }))}
        </List.Section>
      )}
      <List.Section title={`${shortName(about.from)} into ${shortName(about.to)}`}>
        {now.rows.map((row, i) =>
          item(
            `row-${i}`,
            row.text,
            row.engines.map(({ id, ms }) => `${NAMES[id]} ${seconds(ms)}`),
            () => now.current(row, () => written.current),
          ),
        )}
      </List.Section>
      <List.Section title="Meanings">
        {now.senses.map(({ word = "", ...sense }, i) => (
          <List.Item
            key={i}
            title={word}
            subtitle={sense.note}
            accessories={[{ text: sense.pos }]}
            detail={
              <List.Item.Detail
                markdown={`**${plain(word)}**\n\n${plain(sense.example ?? "")}\n\n*${plain(sense.exampleTranslation ?? "")}*`}
              />
            }
            actions={actions(async () => ({ ...about, text: word }), { ...about, text: word })}
          />
        ))}
      </List.Section>
      <List.Section title="Also in">
        {now.others.map(({ to, text }) =>
          item(`also-${to}`, text, [shortName(to)], async () => ({ ...about, to, text }), to),
        )}
      </List.Section>
    </List>
  );
}

/** The same text translated as the person says in the search bar. */
function useWish(wish: string, { source, from, to }: Omit<Said, "text">) {
  const [answer, setAnswer] = useState({ text: "", busy: false });
  useEffect(() => {
    setAnswer((old) => ({ text: wish ? old.text : "", busy: !!wish }));
    if (!wish) return;
    const abort = new AbortController();
    const { signal } = abort;
    const timer = setTimeout(() => {
      translate("gemini", { source, from, to }, { signal }, `For this text, above all else: ${wish}`).then(
        (text) => setAnswer({ text, busy: false }),
        (e) => {
          if (signal.aborted) return;
          setAnswer({ text: "", busy: false });
          void failed("Could not do that", e);
        },
      );
    }, 500);
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
  }, [wish, source, from, to]);
  return answer;
}

/** Before there is a text: what was copied and the last translations. */
function Beginning() {
  const [copied, setCopied] = useState("");
  const [recent, setRecent] = useState<Entry[]>([]);
  useEffect(() => {
    void Clipboard.readText().then((text) => setCopied(text?.trim() ?? ""));
    void readHistory().then((all) => setRecent(all.slice(0, 12)));
  }, []);
  return (
    <>
      {copied && (
        <List.Section title="On the clipboard">
          <List.Item
            title={oneLine(copied).slice(0, 200)}
            icon={Icon.Clipboard}
            actions={
              <ActionPanel>
                <Action.Push title="Translate" icon={Icon.Globe} target={<Translations given={copied} />} />
              </ActionPanel>
            }
          />
        </List.Section>
      )}
      <List.Section title="Recent">
        {recent.map((entry) => (
          <List.Item
            key={entry.at}
            title={oneLine(entry.text)}
            subtitle={oneLine(entry.source)}
            accessories={[{ text: shortName(entry.to) }]}
            actions={
              <ActionPanel>
                <Give said={async () => entry} />
                <Action.Push
                  title="Translate Again"
                  icon={Icon.Globe}
                  target={<Translations given={entry.source} into={entry.to} />}
                />
              </ActionPanel>
            }
          />
        ))}
      </List.Section>
    </>
  );
}

type ActionsProps = {
  said: () => Promise<Said | undefined>;
  /** What the row shows. */
  shown: Said;
  server?: Server;
  onTarget: (code: string) => void;
  onEveryone?: () => void;
  onDetail: () => void;
};

function Actions({ said, shown, server, onTarget, onEveryone, onDetail }: ActionsProps) {
  const { source, from, to, text } = shown;
  return (
    <ActionPanel>
      <Give said={said} />
      <ActionPanel.Section>
        <Action.Push
          title="Other Ways to Say It"
          icon={Icon.List}
          shortcut={{ modifiers: ["cmd"], key: "o" }}
          target={<Ways said={shown} />}
        />
        <Action.Push
          title="Rewrite"
          icon={Icon.Pencil}
          shortcut={{ modifiers: ["cmd"], key: "r" }}
          target={<Rewrite text={text} language={to} original={source} />}
        />
        <Action.Push
          title="Explain"
          icon={Icon.QuestionMarkCircle}
          shortcut={{ modifiers: ["cmd"], key: "e" }}
          target={<Explain said={shown} />}
        />
        <Action
          title="Listen"
          icon={Icon.SpeakerOn}
          shortcut={{ modifiers: ["cmd"], key: "l" }}
          onAction={() => void listen(text, to).catch((e) => failed("Could not read it", e))}
        />
        <Action.Push
          title="Translate Back"
          icon={Icon.ArrowCounterClockwise}
          shortcut={{ modifiers: ["cmd"], key: "b" }}
          target={<Translations given={text} into={from} />}
        />
      </ActionPanel.Section>
      <ActionPanel.Section>
        <ActionPanel.Submenu title="Translate into…" icon={Icon.Globe} shortcut={{ modifiers: ["cmd"], key: "t" }}>
          {[...settings.languages, ...rest].map((code) => (
            <Action key={code} title={languageName(code)} onAction={() => onTarget(code)} />
          ))}
        </ActionPanel.Submenu>
        {onEveryone && server?.engines.includes("cohere") && (
          <Action
            title="Ask Cohere Too"
            icon={Icon.PlusCircle}
            shortcut={{ modifiers: ["cmd"], key: "m" }}
            onAction={onEveryone}
          />
        )}
        <Action
          title="Show or Hide the Whole Text"
          icon={Icon.AppWindowSidebarRight}
          shortcut={{ modifiers: ["cmd"], key: "d" }}
          onAction={onDetail}
        />
        {server && (
          <Action.OpenInBrowser
            title="Open in Verso"
            icon="icon.png"
            shortcut={{ modifiers: ["cmd", "shift"], key: "o" }}
            // After the # so the text never reaches a server.
            url={`${server.address}/#${new URLSearchParams({ q: source, from: bcp47(from), to: bcp47(to) })}`}
          />
        )}
      </ActionPanel.Section>
    </ActionPanel>
  );
}
