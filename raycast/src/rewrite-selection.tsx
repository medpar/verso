import { getSelectedText, Icon, List } from "@raycast/api";
import { useEffect, useState } from "react";
import { languageOf } from "./lib/engines";
import { Rewrite } from "./views/assistant";
import { Connect, useServer } from "./views/connect";

export default function Command() {
  const { server, reload } = useServer();
  const [text, setText] = useState<string>();
  useEffect(() => void getSelectedText().then(setText, () => setText("")), []);
  if (server === null) return <Connect onDone={reload} />;
  if (text === undefined || !server) return <List isLoading />;
  if (!text.trim())
    return (
      <List>
        <List.EmptyView icon={Icon.Text} title="Select some text first" description="Then run this command again." />
      </List>
    );
  return <Rewrite text={text} language={languageOf(text)} pastes />;
}
