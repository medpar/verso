import { getSelectedText, List } from "@raycast/api";
import { useEffect, useState } from "react";
import { Translations } from "./views/translations";

export default function Command() {
  const [text, setText] = useState<string>();
  useEffect(() => void getSelectedText().then(setText, () => setText("")), []);
  if (text === undefined) return <List isLoading />;
  // Without a selection it is the same as Translate.
  return text.trim() ? <Translations given={text} /> : <Translations />;
}
