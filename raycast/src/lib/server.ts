import { LocalStorage, OAuth } from "@raycast/api";
import { setDoor } from "../../../src/lib/engines/door";
import type { EngineId } from "../../../src/lib/engines/types";

/** The person's own Verso, which has the keys. Raycast only has a token for it, kept in the Keychain. */
export type Server = { address: string; engines: EngineId[] };

const client = new OAuth.PKCEClient({
  redirectMethod: OAuth.RedirectMethod.App,
  providerName: "Verso",
  providerIcon: "icon.png",
  providerId: "verso",
  description: "Allow it in your browser and you are done.",
});

const NAME = "server";
export const savedServer = async (): Promise<Server | undefined> => {
  const saved = await LocalStorage.getItem<string>(NAME);
  return saved ? (JSON.parse(saved) as Server) : undefined;
};

/** "verso.example.com/settings" -> "https://verso.example.com" */
export function originOf(address: string): string {
  const { protocol, origin, hostname } = new URL(
    /^https?:/i.test(address.trim()) ? address.trim() : `https://${address.trim()}`,
  );
  if (protocol !== "https:" && !/(^|\.)localhost$/.test(hostname))
    throw new Error("The address has to start with https");
  return origin;
}

async function call<T>(address: string, what: string, init: RequestInit): Promise<T> {
  const response = await fetch(`${address}/api/my?do=${what}`, { ...init, signal: AbortSignal.timeout(15_000) });
  const said = (await response.json().catch(() => ({}))) as T & { message?: string };
  if (response.ok) return said;
  if (response.status === 401) await client.removeTokens();
  throw new Error(
    response.status === 404 ? "There is no private Verso at this address" : (said.message ?? "Verso did not answer"),
  );
}

const engines = (address: string, token: string) =>
  call<{ engines: EngineId[] }>(address, "me", { headers: { Authorization: `Bearer ${token}` } }).then(
    (me) => me.engines,
  );

/** Opens the browser, where the person lets Raycast in. */
export async function connect(typed: string): Promise<void> {
  const address = originOf(typed);
  const request = await client.authorizationRequest({ endpoint: `${address}/`, clientId: "raycast", scope: "" });
  const { authorizationCode } = await client.authorize(request);
  const token = await call<OAuth.TokenResponse>(address, "token", {
    method: "POST",
    body: JSON.stringify({ code: authorizationCode, code_verifier: request.codeVerifier, name: "Raycast" }),
  });
  await client.setTokens(token);
  await LocalStorage.setItem(NAME, JSON.stringify({ address, engines: await engines(address, token.access_token) }));
  opening = undefined;
}

let opening: Promise<Server | undefined> | undefined;

/** Gets the engines ready. Undefined when Raycast is not connected. */
export const openDoor = () => (opening ??= open());

async function open(): Promise<Server | undefined> {
  const [server, tokens] = await Promise.all([savedServer(), client.getTokens()]);
  if (!server || !tokens) return undefined;
  const { address } = server;
  setDoor({
    has: (id) => server.engines.includes(id),
    address: (id) => `${address}/api/my?do=${id}`,
    headers: () => ({ Authorization: `Bearer ${tokens.accessToken}` }),
    closed: () => void client.removeTokens(),
  });
  // Also opens the connection, so the first translation does not have to. What it says counts from the next time.
  void engines(address, tokens.accessToken)
    .then((now) => LocalStorage.setItem(NAME, JSON.stringify({ address, engines: now })))
    .catch(() => undefined);
  return server;
}
