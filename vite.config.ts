import { readFileSync } from "node:fs";
import type { IncomingMessage } from "node:http";
import type { Plugin } from "vite";
import { defineConfig } from "vitest/config";
import solid from "vite-plugin-solid";
import * as deepl from "./api/deepl.ts";

// The same rule as in vercel.json.
const proxy = {
  "/models": {
    target: "https://storage.googleapis.com/moz-fx-translations-data--303e-prod-translations-data",
    changeOrigin: true,
  },
};

export default defineConfig({
  test: { setupFiles: "test/setup.ts" },
  plugins: [solid(), bergamot(), deeplInDev(), serviceWorker()],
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

/** Runs the Vercel function during `vite dev` and `vite preview`. */
function deeplInDev(): Plugin {
  const middleware = async (req: IncomingMessage, res: import("node:http").ServerResponse, next: () => void) => {
    if (!req.url?.startsWith("/api/deepl")) return next();
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    const request = new Request(`http://${req.headers.host}${req.url}`, {
      method: req.method,
      headers: Object.entries(req.headers).flatMap(([k, v]) => (typeof v === "string" ? [[k, v]] : [])) as [
        string,
        string,
      ][],
      body: req.method === "POST" ? Buffer.concat(chunks) : undefined,
    });
    const response = await (req.method === "POST" ? deepl.POST : deepl.GET)(request);
    res.writeHead(response.status, Object.fromEntries(response.headers));
    res.end(Buffer.from(await response.arrayBuffer()));
  };
  return {
    name: "deepl-in-dev",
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
