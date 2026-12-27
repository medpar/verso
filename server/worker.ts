/** The private copy on Cloudflare: the same app, with the owner's keys behind a passkey. */
import { DurableObject } from "cloudflare:workers";
import * as deepl from "../api/deepl.js";
import { my, type Env } from "./my.js";
import { fromElsewhere, refuse } from "./relay.js";

/** What the server remembers, in one place in the world, so what is removed is gone. */
export class Keep extends DurableObject {
  get(name: string) {
    return this.ctx.storage.get(name);
  }
  put(name: string, value: unknown) {
    return this.ctx.storage.put(name, value);
  }
  async add(name: string, amount: number) {
    const sum = (((await this.ctx.storage.get(name)) as number) ?? 0) + amount;
    await this.ctx.storage.put(name, sum);
    return sum;
  }
}

type Bindings = Omit<Env, "KEEP"> & {
  KEEP: { getByName(name: string): Env["KEEP"] };
  ASSETS: { fetch(request: Request): Promise<Response> };
};

const MODELS = "https://storage.googleapis.com/moz-fx-translations-data--303e-prod-translations-data";

export default {
  async fetch(request: Request, env: Bindings): Promise<Response> {
    const { pathname } = new URL(request.url);
    if (pathname === "/api/my") return my(request, { ...env, KEEP: env.KEEP.getByName(env.OWNER_HOST) });
    // For a DeepL key written in settings.
    if (pathname === "/api/deepl") return deepl.POST(request);
    // The same rule as in vercel.json.
    if (pathname.startsWith("/models/")) {
      if (fromElsewhere(request)) return refuse(403, "Not allowed from here");
      const cache = { cacheEverything: true, cacheTtl: 30 * 24 * 60 * 60 };
      return fetch(MODELS + pathname, { cf: cache } as RequestInit);
    }
    return pathname.startsWith("/api/") ? refuse(404, "Nothing here") : env.ASSETS.fetch(request);
  },
};
