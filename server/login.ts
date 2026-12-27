import { createHash, createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type AuthenticatorTransport,
  type RegistrationResponseJSON,
} from "@simplewebauthn/server";
import type { Env } from "./my.js";

export type Passkey = {
  id: string;
  /** The public half: it checks signatures and lets nobody in. */
  publicKey: string;
  counter: number;
  transports?: string[];
  name: string;
  added: number;
};

/** A program that uses the engines with a token of its own, such as the Raycast extension. */
export type App = { id: string; name: string; added: number };

const SESSION = "__Host-verso";
const CHALLENGE = "__Host-verso-challenge";
/**
 * No browser keeps a cookie for longer than 400 days, and Brave for 180. Every visit starts the time again, so the
 * session only ends for someone who stays away for that long.
 */
const LONGEST = 400 * 24 * 60 * 60;
const MINUTES = 5;

type Kind = "session" | "sign-in" | "add" | "code" | "app";
type Body = {
  invite?: string;
  name?: string;
  id?: string;
  response?: unknown;
  challenge?: string;
  code?: string;
  code_verifier?: string;
};

const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
const cookie = (name: string, value: string, age: number) =>
  `${name}=${value}; Path=/; Max-Age=${age}; HttpOnly; Secure; SameSite=Strict`;

/** Who can come in, read again after a few minutes so that what is removed stops working everywhere. */
let known: { passkeys: Passkey[]; apps: App[]; at: number } | undefined;

const say = (value: object, cookies: string[] = [], status = 200) => {
  const response = Response.json(value, { status, headers: { "Cache-Control": "no-store" } });
  for (const c of cookies) response.headers.append("Set-Cookie", c);
  return response;
};
const no = (message: string, status = 400) => say({ message }, [cookie(CHALLENGE, "", 0)], status);

export function signedOut(): Response {
  const response = say({ message: "You are signed out." }, [], 401);
  response.headers.set("X-Verso", "signed-out");
  return response;
}

/** Everything about signing in to the private copy at `origin`. Its passkeys work nowhere else. */
export function door(request: Request, env: Env, origin: string, engines: string[]) {
  if (!env.SESSION_SECRET) throw new Error("SESSION_SECRET is missing");
  const rpID = new URL(origin).hostname;

  const mac = (kind: Kind | "owner", text: string) =>
    createHmac("sha256", env.SESSION_SECRET).update(`${kind}\n${text}`).digest("base64url");

  /** A value only this server can have written. It says what it is for, so a challenge never passes for a session. */
  const seal = (kind: Kind, value: object) => {
    const text = Buffer.from(JSON.stringify(value)).toString("base64url");
    return `${text}.${mac(kind, text)}`;
  };
  function open<T>(kind: Kind, sealed = ""): T | undefined {
    const [text = "", proof = ""] = sealed.split(".");
    return same(proof, mac(kind, text)) ? JSON.parse(Buffer.from(text, "base64url").toString()) : undefined;
  }
  const cookieOf = (name: string) =>
    request.headers
      .get("cookie")
      ?.split(/; */)
      .find((c) => c.startsWith(`${name}=`))
      ?.slice(name.length + 1);

  async function guests(fresh = false) {
    if (fresh || !known || Date.now() - known.at > MINUTES * 60_000) {
      const [passkeys, apps] = await Promise.all([env.KEEP.get<Passkey[]>("passkeys"), env.KEEP.get<App[]>("apps")]);
      known = { passkeys: passkeys ?? [], apps: apps ?? [], at: Date.now() };
    }
    return known;
  }
  const passkeys = async (fresh = false) => (await guests(fresh)).passkeys;
  async function keep(list: Passkey[]): Promise<void> {
    await env.KEEP.put("passkeys", list);
    known = { ...(await guests()), passkeys: list };
  }
  async function keepApps(apps: App[]): Promise<void> {
    await env.KEEP.put("apps", apps);
    known = { ...(await guests()), apps };
  }

  /** The passkey this browser signed in with, if it is still one of ours. */
  async function owner(): Promise<Passkey | undefined> {
    const session = open<{ passkey: string }>("session", cookieOf(SESSION));
    return session && (await passkeys()).find((p) => p.id === session.passkey);
  }

  /** The connected app that sent this request. It can use the engines and nothing else. */
  async function app(): Promise<App | undefined> {
    const token = open<{ app: string }>("app", /^Bearer (.+)$/.exec(request.headers.get("authorization") ?? "")?.[1]);
    return token && (await guests()).apps.find((a) => a.id === token.app);
  }

  /** Who is here and what they can use. Every visit starts the 400 days again. */
  async function welcome(passkey: Passkey): Promise<Response> {
    const { passkeys, apps } = await guests();
    const list = passkeys.map(({ id, name, added }) => ({ id, name, added, here: id === passkey.id }));
    return say({ engines, passkeys: list, apps }, [
      cookie(SESSION, seal("session", { passkey: passkey.id }), LONGEST),
      cookie(CHALLENGE, "", 0),
    ]);
  }

  /** Remembers a challenge in the browser that asked for it, for five minutes. */
  const ask = (kind: Kind, options: { challenge: string }) =>
    say(options, [
      cookie(CHALLENGE, seal(kind, { is: options.challenge, until: Date.now() + MINUTES * 60_000 }), MINUTES * 60),
    ]);
  function asked(kind: Kind): string | undefined {
    const challenge = open<{ is: string; until: number }>(kind, cookieOf(CHALLENGE));
    return challenge && challenge.until > Date.now() ? challenge.is : undefined;
  }

  /** An invitation is a long random text in a link. The server only has its hash and its end, and it works once. */
  async function invited(token: unknown): Promise<string | undefined> {
    const [hash = "", until] = env.INVITE?.split(".") ?? [];
    if (typeof token !== "string" || !/^[\w-]{43}$/.test(token) || !(Number(until) > Date.now())) return;
    if (!same(hash, createHash("sha256").update(token).digest("base64url"))) return;
    return (await env.KEEP.get("used invitation")) === hash ? undefined : hash;
  }

  async function answer(what: string): Promise<Response | undefined> {
    if (what === "me" && request.method === "GET") {
      const me = await owner();
      if (me) return welcome(me);
      return (await app()) ? say({ engines }) : signedOut();
    }
    if (request.method !== "POST") return;
    const body = (await request.json().catch(() => ({}))) as Body;

    switch (what) {
      case "sign-in":
        return ask("sign-in", await generateAuthenticationOptions({ rpID, userVerification: "required" }));

      case "signed-in": {
        const response = body.response as AuthenticationResponseJSON | undefined;
        const expectedChallenge = asked("sign-in");
        if (!expectedChallenge) return no("That took too long. Try again.");
        const list = await passkeys(true);
        const passkey = list.find((p) => p.id === response?.id);
        if (!response || !passkey) return no("This passkey does not open this copy of Verso.", 403);
        const result = await verifyAuthenticationResponse({
          response,
          expectedChallenge,
          expectedOrigin: origin,
          expectedRPID: rpID,
          requireUserVerification: true,
          credential: {
            id: passkey.id,
            publicKey: new Uint8Array(Buffer.from(passkey.publicKey, "base64url")),
            counter: passkey.counter,
          },
        }).catch(() => undefined);
        if (!result?.verified) return no("The passkey could not be checked. Try again.", 403);
        const counter = result.authenticationInfo.newCounter;
        if (counter !== passkey.counter) await keep(list.map((p) => (p.id === passkey.id ? { ...p, counter } : p)));
        return welcome(passkey);
      }

      case "add":
        if (!(await owner()) && !(await invited(body.invite)))
          return no("This invitation is no longer valid. Make another one.", 403);
        return ask(
          "add",
          await generateRegistrationOptions({
            rpName: "Verso",
            rpID,
            userName: "owner",
            userDisplayName: "Verso",
            userID: new Uint8Array(Buffer.from(mac("owner", rpID), "base64url")),
            excludeCredentials: (await passkeys(true)).map(({ id, transports }) => ({
              id,
              transports: transports as AuthenticatorTransport[],
            })),
            authenticatorSelection: { residentKey: "required", userVerification: "required" },
          }),
        );

      case "added": {
        const me = await owner();
        const invitation = await invited(body.invite);
        if (!me && !invitation) return no("This invitation is no longer valid. Make another one.", 403);
        const expectedChallenge = asked("add");
        if (!expectedChallenge) return no("That took too long. Try again.");
        const result = await verifyRegistrationResponse({
          response: body.response as RegistrationResponseJSON,
          expectedChallenge,
          expectedOrigin: origin,
          expectedRPID: rpID,
          requireUserVerification: true,
        }).catch(() => undefined);
        if (!result?.verified) return no("The passkey could not be checked. Try again.");
        // First the invitation goes, so that it cannot be used twice.
        if (invitation) await env.KEEP.put("used invitation", invitation);
        const { credential } = result.registrationInfo;
        const passkey: Passkey = {
          id: credential.id,
          publicKey: Buffer.from(credential.publicKey).toString("base64url"),
          counter: credential.counter,
          transports: credential.transports,
          name: String(body.name ?? "").slice(0, 60) || "Passkey",
          added: Date.now(),
        };
        await keep([...(await passkeys(true)).filter((p) => p.id !== passkey.id), passkey]);
        return welcome(me ?? passkey);
      }

      case "remove": {
        const me = await owner();
        if (!me) return signedOut();
        const rest = (await passkeys(true)).filter((p) => p.id !== body.id);
        if (!rest.length) return no("The last passkey stays, or nobody could come in.");
        await keep(rest);
        return body.id === me.id ? say({}, [cookie(SESSION, "", 0)]) : welcome(me);
      }

      // Connecting an app, as in OAuth with PKCE: the person allows it here, in a browser that is signed in, and the app
      // changes the code for its token. The code is worth nothing without the secret that only the app knows.
      case "connect":
        if (!(await owner())) return signedOut();
        if (!/^[\w-]{43}$/.test(body.challenge ?? "")) return no("This request is not complete.");
        return say({
          code: seal("code", { app: randomUUID(), is: body.challenge, until: Date.now() + MINUTES * 60_000 }),
        });

      case "token": {
        const code = open<{ app: string; is: string; until: number }>("code", body.code);
        const proof = createHash("sha256")
          .update(String(body.code_verifier ?? ""))
          .digest("base64url");
        const { apps } = await guests(true);
        if (!code || code.until < Date.now() || !same(code.is, proof) || apps.some((a) => a.id === code.app))
          return no("This code is no longer valid. Connect again.", 403);
        const name = String(body.name ?? "").slice(0, 60) || "App";
        await keepApps([...apps, { id: code.app, name, added: Date.now() }]);
        return say({ access_token: seal("app", { app: code.app }), token_type: "Bearer" });
      }

      case "disconnect": {
        const me = await owner();
        if (!me) return signedOut();
        await keepApps((await guests(true)).apps.filter((a) => a.id !== body.id));
        return welcome(me);
      }

      case "sign-out":
        return say({}, [cookie(SESSION, "", 0)]);
    }
  }

  return { owner, app, answer };
}
