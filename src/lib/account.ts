import { createSignal } from "solid-js";
import { setDoor } from "./engines/door";
import type { KeyedEngine } from "./settings";

/**
 * One address of Verso can be private: its server holds the owner's keys and uses them only for browsers that signed in
 * with a passkey. Everywhere else there is nothing to sign in to, and people bring their own keys.
 */
export const isPrivate =
  location.hostname === "verso.localhost" || (__OWNER_HOST__ !== "" && location.host === __OWNER_HOST__);

export type Passkey = { id: string; name: string; added: number; here: boolean };
export type App = { id: string; name: string; added: number };
export type Account = { engines: KeyedEngine[]; passkeys: Passkey[]; apps?: App[] };

const STORE = "verso.account";
const read = (): Account | undefined => {
  try {
    return (isPrivate && JSON.parse(localStorage.getItem(STORE) ?? "null")) || undefined;
  } catch {
    return undefined;
  }
};

/** What the server said last time, so the page opens at once and asks afterwards. */
const [account, remember] = createSignal(read());
export { account };

function setAccount(next: Account | undefined): void {
  if (next) localStorage.setItem(STORE, JSON.stringify(next));
  else localStorage.removeItem(STORE);
  remember(next);
}

export const signedOut = () => setAccount(undefined);

/** Whether the server has a key for this engine. */
export const serverHas = (id: string) => !!account()?.engines.some((e) => e === id);

export const my = (what: string) => `/api/my?do=${what}`;

let last = 0;
/** Asks who is here. It also renews the session and wakes the server up before the first translation. */
export async function visit(): Promise<void> {
  if (!account() || Date.now() - last < 4 * 60_000) return;
  last = Date.now();
  const response = await fetch(my("me")).catch(() => undefined);
  if (response?.ok) setAccount(await response.json());
  else if (response?.status === 401) signedOut();
  // Without a connection the page stays open: the engine on the device still works.
  else last = 0;
}

async function post<T>(what: string, body: object = {}): Promise<T> {
  const response = await fetch(my(what), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }).catch(() => {
    throw new Error("Could not reach Verso. Check your connection.");
  });
  const json = await response.json().catch(() => ({}));
  if (response.headers.has("x-verso")) signedOut();
  if (!response.ok) throw new Error(json.message ?? "That did not work. Try again.");
  return json;
}

const webauthn = () => import("@simplewebauthn/browser");

export async function signIn(): Promise<void> {
  const [{ startAuthentication }, optionsJSON] = await Promise.all([webauthn(), post<never>("sign-in")]);
  const response = await startAuthentication({ optionsJSON }).catch(refused);
  setAccount(await post<Account>("signed-in", { response }));
}

/** Creates a passkey on this device, with an invitation or while signed in. */
export async function addPasskey(invite?: string): Promise<void> {
  const [{ startRegistration }, optionsJSON] = await Promise.all([webauthn(), post<never>("add", { invite })]);
  const response = await startRegistration({ optionsJSON }).catch(refused);
  setAccount(await post<Account>("added", { invite, name: deviceName(), response }));
}

export async function removePasskey(passkey: Passkey): Promise<void> {
  const next = await post<Account>("remove", { id: passkey.id });
  if (passkey.here) signedOut();
  else setAccount(next);
}

/** Where Raycast waits for an answer. Nothing else can be sent a code. */
const RAYCAST = /^(raycast:\/\/|com\.raycast:\/)oauth\?package_name=Extension$/;
export type Request = { challenge: string; state: string; back: string };

/** An app that asks to use this copy, in the address: the standard form of OAuth. */
export function requested(): Request | undefined {
  const query = new URLSearchParams(location.search);
  const [challenge, state, back] = ["code_challenge", "state", "redirect_uri"].map((name) => query.get(name) ?? "");
  return isPrivate && challenge && RAYCAST.test(back) ? { challenge, state, back } : undefined;
}

/** Lets the app in, and gives the address that takes the person back to it. */
export async function allow({ challenge, state, back }: Request): Promise<string> {
  const { code } = await post<{ code: string }>("connect", { challenge });
  return `${back}&${new URLSearchParams({ code, state })}`;
}

/** Opens the extension, which then asks to be let in. */
export const RAYCAST_CONNECT = `raycast://extensions/medpar/verso/connect?arguments=${encodeURIComponent(
  JSON.stringify({ address: location.origin }),
)}`;

export const disconnect = async (app: App) => setAccount(await post<Account>("disconnect", { id: app.id }));

export async function signOut(): Promise<void> {
  await post("sign-out");
  signedOut();
}

function refused(e: unknown): never {
  const name = e instanceof Error ? e.name : "";
  if (name === "InvalidStateError") throw new Error("This device already has a passkey for Verso.");
  if (name === "NotAllowedError" || name === "AbortError") throw new Error("No passkey was used. Try again.");
  throw e;
}

/** "Brave on Mac", to tell passkeys apart in settings. */
function deviceName(): string {
  const ua = navigator.userAgent;
  const find = (all: [RegExp, string][]) => all.find(([test]) => test.test(ua))?.[1];
  const browser =
    "brave" in navigator
      ? "Brave"
      : find([
          [/Edg/, "Edge"],
          [/Firefox|FxiOS/, "Firefox"],
          [/Chrome|CriOS/, "Chrome"],
          [/Safari/, "Safari"],
        ]);
  const system = find([
    [/iPhone/, "iPhone"],
    [/iPad/, "iPad"],
    [/Android/, "Android"],
    [/Mac/, "Mac"],
    [/Windows/, "Windows"],
    [/Linux/, "Linux"],
  ]);
  return `${browser ?? "Browser"} on ${system ?? "this device"}`;
}

if (isPrivate) {
  setDoor({ has: serverHas, address: my, closed: signedOut });
  window.addEventListener("storage", (e) => e.key === STORE && remember(read()));
  document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && void visit());
}
