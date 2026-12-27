import { door, signedOut } from "./login.js";
import { fromElsewhere, passOn, refuse, toDeepl } from "./relay.js";

/** What the private copy needs around it. In development `vite.config.ts` provides it, on Cloudflare the Worker does. */
export type Env = {
  /** Its only address, such as verso.example.com. */
  OWNER_HOST: string;
  /** Signs the sessions. A new one signs everybody out. */
  SESSION_SECRET: string;
  /** The hash of an open invitation and when it ends: see scripts/invite.mjs. */
  INVITE?: string;
  GEMINI_API_KEY?: string;
  DEEPL_API_KEY?: string;
  COHERE_API_KEY?: string;
  GOOGLE_API_KEY?: string;
  /** Remembers the passkeys, the connected apps and what Google has translated this month. */
  KEEP: {
    get<T>(name: string): Promise<T | undefined>;
    put(name: string, value: unknown): Promise<void>;
    /** Adds to a number and returns the new one. */
    add(name: string, amount: number): Promise<number>;
  };
};

type Relay = {
  key: "GEMINI_API_KEY" | "DEEPL_API_KEY" | "COHERE_API_KEY" | "GOOGLE_API_KEY";
  run: (request: Request, key: string, env: Env) => Promise<Response>;
};
const RELAYS: Record<string, Relay> = {
  gemini: {
    key: "GEMINI_API_KEY",
    run: (request, key) =>
      passOn(request, "https://generativelanguage.googleapis.com/v1beta/interactions?alt=sse", {
        "x-goog-api-key": key,
      }),
  },
  deepl: { key: "DEEPL_API_KEY", run: toDeepl },
  cohere: {
    key: "COHERE_API_KEY",
    run: (request, key) => passOn(request, "https://api.cohere.com/v2/chat", { Authorization: `Bearer ${key}` }),
  },
  google: { key: "GOOGLE_API_KEY", run: toGoogle },
};

/** Google charges after 500,000 characters a month. Verso stops before that, and the other engines go on. */
const GOOGLE_FREE = 490_000;

async function toGoogle(request: Request, key: string, env: Env): Promise<Response> {
  const { q } = (await request
    .clone()
    .json()
    .catch(() => ({}))) as { q?: string[] };
  const length = [q ?? []].flat().reduce((sum, text) => sum + [...String(text)].length, 0);
  const month = new Date().toISOString().slice(0, 7);
  if ((await env.KEEP.add(`google ${month}`, length)) > GOOGLE_FREE)
    return refuse(456, "The free characters of this month are used up");
  return passOn(request, "https://translation.googleapis.com/language/translate/v2", { "X-goog-api-key": key });
}

/**
 * `/api/my` of the private copy. The keys stay here, and only a browser that signed in with a passkey can use them, or
 * an app that someone connected from such a browser.
 */
export async function my(request: Request, env: Env): Promise<Response> {
  const { host, origin, searchParams } = new URL(request.url);
  if (!env.OWNER_HOST || host !== env.OWNER_HOST) return refuse(404, "Nothing here");
  if (fromElsewhere(request) || (request.headers.get("origin") ?? origin) !== origin)
    return refuse(403, "Not allowed from here");

  const what = searchParams.get("do") ?? "";
  const relay = Object.hasOwn(RELAYS, what) ? RELAYS[what] : undefined;
  const engines = Object.keys(RELAYS).filter((id) => env[RELAYS[id].key]);
  const { owner, app, answer } = door(request, env, origin, engines);
  if (!relay) return (await answer(what)) ?? refuse(404, "Nothing here");
  if (!(await owner()) && !(await app())) return signedOut();
  const key = env[relay.key];
  return key ? relay.run(request, key, env) : refuse(404, "There is no key for this engine");
}
