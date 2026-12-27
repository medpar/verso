import { Action, ActionPanel, Form, Icon, showToast, Toast } from "@raycast/api";
import { useEffect, useState } from "react";
import { connect, openDoor, savedServer, type Server } from "../lib/server";
import { failed } from "./give";

/** The server once it is known, null when Raycast is not connected to any. */
export function useServer() {
  const [server, setServer] = useState<Server | null>();
  const load = () => openDoor().then((found) => setServer(found ?? null));
  useEffect(() => void load().catch(() => setServer(null)), []);
  return { server, reload: load };
}

/** Lets Raycast use the engines of the person's Verso. Nothing happens before they press Connect. */
export function Connect({ address: asked, onDone }: { address?: string; onDone: () => unknown }) {
  const [address, setAddress] = useState(asked ?? "");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!asked) void savedServer().then((saved) => saved && setAddress((now) => now || saved.address));
  }, []);

  const submit = async () => {
    setBusy(true);
    try {
      await connect(address);
      await showToast({ style: Toast.Style.Success, title: "Connected" });
      await onDone();
    } catch (e) {
      await failed("Could not connect", e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Form
      isLoading={busy}
      actions={
        <ActionPanel>
          <Action.SubmitForm title="Connect" icon={Icon.Link} onSubmit={submit} />
        </ActionPanel>
      }
    >
      <Form.Description text="Raycast translates with the engines of your own Verso. Your browser opens once so you can allow it. No key leaves your server." />
      <Form.TextField
        id="address"
        title="Your Verso"
        placeholder="verso.example.com"
        value={address}
        onChange={setAddress}
      />
    </Form>
  );
}
