import { createHash, createHmac } from "node:crypto";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { my, type Env } from "../server/my";

const HOME = "https://verso.example.com";
const upstream = vi.fn(async (_url: string, _init: RequestInit) => new Response("data: {}\n\n"));
const kept = new Map<string, unknown>([
  ["passkeys", [{ id: "mine", publicKey: "", counter: 0, name: "Mac", added: 0 }]],
]);
const env: Env = {
  OWNER_HOST: "verso.example.com",
  SESSION_SECRET: "a secret for tests",
  GEMINI_API_KEY: "the-owners-key",
  KEEP: {
    get: async <T>(name: string) => kept.get(name) as T,
    put: async (name, value) => void kept.set(name, value),
    add: async (name, amount) => {
      kept.set(name, ((kept.get(name) as number) ?? 0) + amount);
      return kept.get(name) as number;
    },
  },
};

beforeEach(() => {
  upstream.mockClear();
  vi.stubGlobal("fetch", upstream);
});
afterEach(() => vi.unstubAllGlobals());

const session = (passkey: string, secret = "a secret for tests", kind = "session") => {
  const text = Buffer.from(JSON.stringify({ passkey })).toString("base64url");
  return `__Host-verso=${text}.${createHmac("sha256", secret).update(`${kind}\n${text}`).digest("base64url")}`;
};
const ask = (what: string, headers: Record<string, string> = {}, at = HOME) =>
  new Request(`${at}/api/my?do=${what}`, { method: "POST", body: "{}", headers });

test("the owner's key is used for a signed-in browser and never shown", async () => {
  const response = await my(ask("gemini", { cookie: session("mine"), "sec-fetch-site": "same-origin" }), env);
  expect(response.status).toBe(200);
  expect(new Headers(upstream.mock.calls[0][1].headers).get("x-goog-api-key")).toBe("the-owners-key");
  expect(JSON.stringify([...response.headers]) + (await response.text())).not.toContain("the-owners-key");
});

test("nobody else gets an engine", async () => {
  const refused: [string, Request, number][] = [
    ["no session", ask("gemini"), 401],
    ["made up", ask("gemini", { cookie: "__Host-verso=abc.def" }), 401],
    ["signed with another secret", ask("gemini", { cookie: session("mine", "guess") }), 401],
    ["a challenge as a session", ask("gemini", { cookie: session("mine", undefined, "sign-in") }), 401],
    ["a removed passkey", ask("gemini", { cookie: session("old") }), 401],
    ["another site", ask("gemini", { cookie: session("mine"), "sec-fetch-site": "same-site" }), 403],
    ["another origin", ask("gemini", { cookie: session("mine"), origin: "https://example.com" }), 403],
    ["another address", ask("gemini", { cookie: session("mine") }, "https://public.example.com"), 404],
    ["local development", ask("gemini", { cookie: session("mine") }, "http://verso.localhost"), 404],
    ["an unknown engine", ask("constructor", { cookie: session("mine") }), 404],
  ];
  for (const [name, request, status] of refused)
    expect([name, (await my(request, env)).status]).toEqual([name, status]);
  expect(upstream).not.toHaveBeenCalled();
});

test("nobody adds or removes a passkey without an invitation or a session", async () => {
  expect((await my(ask("add"), env)).status).toBe(403);
  expect((await my(ask("added"), env)).status).toBe(403);
  expect((await my(ask("remove"), env)).status).toBe(401);
});

test("every visit renews the session for as long as a browser allows", async () => {
  const response = await my(new Request(`${HOME}/api/my?do=me`, { headers: { cookie: session("mine") } }), env);
  const [cookie] = response.headers.getSetCookie();
  expect(cookie).toMatch(/^__Host-verso=.+; Path=\/; Max-Age=34560000; HttpOnly; Secure; SameSite=Strict$/);
  expect(await response.json()).toEqual({
    engines: ["gemini"],
    passkeys: [{ id: "mine", name: "Mac", added: 0, here: true }],
    apps: [],
  });
});

test("without its secret the server refuses to work", async () => {
  await expect(my(ask("gemini", { cookie: session("mine") }), { ...env, SESSION_SECRET: "" })).rejects.toThrow(
    "SESSION_SECRET",
  );
  expect(upstream).not.toHaveBeenCalled();
});

test("an app connects once with a code, uses the engines, and nothing else", async () => {
  const cookie = { cookie: session("mine") };
  const post = async (what: string, body: object, headers: Record<string, string> = {}) => {
    const sent = what === "me" ? {} : { method: "POST", body: JSON.stringify(body) };
    const request = new Request(`${HOME}/api/my?do=${what}`, { ...sent, headers });
    const response = await my(request, env);
    return { status: response.status, body: (await response.json().catch(() => ({}))) as Record<string, unknown> };
  };
  const code_verifier = "v".repeat(64);
  const challenge = createHash("sha256").update(code_verifier).digest("base64url");

  expect((await post("connect", { challenge })).status).toBe(401);
  const { code } = (await post("connect", { challenge }, cookie)).body;
  expect((await post("token", { code, code_verifier: "guess" })).status).toBe(403);
  const { access_token } = (await post("token", { code, code_verifier, name: "Raycast" })).body;
  expect((await post("token", { code, code_verifier })).status).toBe(403);

  const bearer = { authorization: `Bearer ${access_token}` };
  expect((await post("me", {}, bearer)).body).toEqual({ engines: ["gemini"] });
  expect((await my(ask("gemini", bearer), env)).status).toBe(200);
  expect((await my(ask("gemini", { authorization: `Bearer ${code}` }), env)).status).toBe(401);
  for (const what of ["connect", "remove", "disconnect"]) expect((await post(what, {}, bearer)).status).toBe(401);
  expect((await post("add", {}, bearer)).status).toBe(403);

  const { apps } = (await post("me", {}, cookie)).body as { apps: { id: string; name: string }[] };
  expect(apps.map((a) => a.name)).toEqual(["Raycast"]);
  await post("disconnect", { id: apps[0].id }, cookie);
  expect((await my(ask("gemini", bearer), env)).status).toBe(401);
});

test("Google stops before it costs money", async () => {
  const google = () =>
    my(
      new Request(`${HOME}/api/my?do=google`, {
        method: "POST",
        body: JSON.stringify({ q: ["x".repeat(300_000)] }),
        headers: { cookie: session("mine") },
      }),
      { ...env, GOOGLE_API_KEY: "google-key" },
    );
  expect((await google()).status).toBe(200);
  expect((await google()).status).toBe(456);
  expect(upstream).toHaveBeenCalledOnce();
});
