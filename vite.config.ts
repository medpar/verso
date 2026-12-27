import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { Readable } from "node:stream";
import type { Plugin } from "vite";
import { defineConfig } from "vitest/config";
import solid from "vite-plugin-solid";
import * as deepl from "./api/deepl.ts";
import { my, type Env } from "./server/my.ts";

// The same rule as in vercel.json.
const proxy = {
  "/models": {
    target: "https://storage.googleapis.com/moz-fx-translations-data--303e-prod-translations-data",
    changeOrigin: true,
  },
};

export default defineConfig({
  // The address of the private copy. In development it is always http://verso.localhost:5180.
  define: { __OWNER_HOST__: JSON.stringify(process.env.OWNER_HOST ?? "") },
  test: { setupFiles: "test/setup.ts" },
  plugins: [solid(), bergamot(), functions(), serviceWorker()],
  worker: { format: "es", plugins: () => [bergamot()] },
  build: { target: "es2023", assetsInlineLimit: 0, chunkSizeWarningLimit: 2000 },
  server: { port: 5180, strictPort: true, proxy },
  preview: { port: 5181, strictPort: true, proxy },
});

/**
 * `virtual:bergamot` is the engine's Emscripten glue as a function of its `Module`, so it runs inside an ES module
 * worker without `importScripts` or a global.
 */
function bergamot(): Plugin {
  const id = "\0bergamot";
  return {
    name: "bergamot",
    resolveId: (source) => (source === "virtual:bergamot" ? id : undefined),
    load(loaded) {
      if (loaded !== id) return;
      const path = "node_modules/@browsermt/bergamot-translator/worker/bergamot-translator-worker.js";
      const glue = readFileSync(path, "utf8").replace("var global_object = this;", "var global_object = globalThis;");
      return `export default function (Module) {\n${glue}\nreturn Module;\n}`;
    },
  };
}

/**
 * Runs the functions of both servers during `vite dev` and `vite preview`. The private copy is at verso.localhost, with
 * the keys from the environment and passkeys that last until the server stops.
 */
function functions(): Plugin {
  const kept = new Map<string, unknown>();
  const KEEP: Env["KEEP"] = {
    get: async <T>(name: string) => kept.get(name) as T | undefined,
    put: async (name, value) => void kept.set(name, value),
    add: async (name, amount) => {
      const sum = ((kept.get(name) as number) ?? 0) + amount;
      kept.set(name, sum);
      return sum;
    },
  };
  const SESSION_SECRET = randomUUID();
  const mine = (request: Request) => {
    const { host, hostname } = new URL(request.url);
    const OWNER_HOST = hostname === "verso.localhost" ? host : "";
    return my(request, { ...process.env, OWNER_HOST, SESSION_SECRET, KEEP });
  };
  const all = { "/api/deepl": deepl, "/api/my": { GET: mine, POST: mine } };
  const middleware = async (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    const run = all[req.url?.split("?")[0] as keyof typeof all]?.[req.method as "GET" | "POST"];
    if (!run) return next();
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    const request = new Request(`http://${req.headers.host}${req.url}`, {
      method: req.method,
      headers: Object.entries(req.headers).flatMap(([k, v]): [string, string][] =>
        typeof v === "string" ? [[k, v]] : [],
      ),
      body: req.method === "POST" ? Buffer.concat(chunks) : undefined,
    });
    const response = await run(request);
    const { "set-cookie": _, ...headers } = Object.fromEntries(response.headers);
    res.writeHead(response.status, { ...headers, "set-cookie": response.headers.getSetCookie() });
    if (response.body) Readable.fromWeb(response.body as import("node:stream/web").ReadableStream).pipe(res);
    else res.end();
  };
  return {
    name: "functions",
    configureServer: (server) => void server.middlewares.use(middleware),
    configurePreviewServer: (server) => void server.middlewares.use(middleware),
  };
}

/** Writes sw.js with the list of files to keep offline. The big optional parts are cached when first used instead. */
function serviceWorker(): Plugin {
  return {
    name: "service-worker",
    apply: "build",
    generateBundle(_, bundle) {
      const files = Object.keys(bundle).filter((name) => /\.(js|css)$/.test(name) && !/pdf|tesseract/i.test(name));
      const shell = ["/", "/fonts/quattro.woff2", "/fonts/quattro-bold.woff2", ...files.map((name) => `/${name}`)];
      const version = files
        .join("")
        .replace(/[^A-Za-z0-9_-]/g, "")
        .slice(-1200);
      let hash = 0;
      for (const c of version) hash = (hash * 31 + c.charCodeAt(0)) | 0;
      const source = readFileSync("src/sw.js", "utf8")
        .replace("__SHELL__", JSON.stringify(shell))
        .replace("__VERSION__", JSON.stringify(`verso-${(hash >>> 0).toString(36)}`));
      this.emitFile({ type: "asset", fileName: "sw.js", source });
    },
  };
}
