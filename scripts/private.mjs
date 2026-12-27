// Builds the private copy and puts it on Cloudflare: `npm run private`. With `npm run private -- keys` it also uploads the
// keys of the engines, straight from 1Password. Its address and where the keys are come from .env.private.
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { build } from "vite";

const root = ".cloudflare/output/v0";
const out = `${root}/workers/default`;
const secret = { type: "secret" };
const keys = ["GEMINI", "DEEPL", "COHERE", "GOOGLE"]
  .map((name) => `${name}_API_KEY`)
  .filter((name) => process.env[name]);
const run = (command, ...args) => execFileSync(command, args, { stdio: "inherit" });

if (!process.env.OWNER_HOST) throw new Error("Say the address of your copy in .env.private");
run("npm", "run", "build");

rmSync(".cloudflare/output", { recursive: true, force: true });
mkdirSync(out, { recursive: true });
await build({
  configFile: false,
  logLevel: "warn",
  publicDir: false,
  ssr: { noExternal: true, target: "webworker" },
  build: {
    ssr: "server/worker.ts",
    outDir: `${out}/bundle`,
    target: "es2024",
    minify: true,
    rolldownOptions: { external: [/^node:/, /^cloudflare:/], output: { entryFileNames: "index.mjs" } },
  },
});

// The website stays on the public address.
cpSync("dist", `${out}/assets`, { recursive: true, filter: (path) => !path.startsWith("dist/about") });
const { headers } = JSON.parse(readFileSync("vercel.json", "utf8"));
const lines = headers.flatMap(({ source, headers }) => [
  source.replace("(.*)", "*"),
  ...headers.map(({ key, value }) => `  ${key}: ${value}`),
]);
writeFileSync(`${out}/assets/_headers`, [...lines, "  X-Robots-Tag: noindex", ""].join("\n"));

writeFileSync(`${root}/config.json`, JSON.stringify({ buildContext: { isPreview: false } }));
writeFileSync(
  `${out}/worker.config.json`,
  JSON.stringify(
    {
      name: "verso",
      compatibilityDate: "2026-09-30",
      compatibilityFlags: ["nodejs_compat"],
      assets: {
        htmlHandling: "auto-trailing-slash",
        notFoundHandling: "none",
        runWorkerFirst: ["/api/*", "/models/*"],
      },
      env: {
        ASSETS: { type: "assets" },
        KEEP: { type: "durable-object", worker: "verso", exportName: "Keep" },
        OWNER_HOST: { type: "text", value: process.env.OWNER_HOST },
        // In Cloudflare, never here.
        SESSION_SECRET: secret,
        INVITE: secret,
        ...Object.fromEntries(keys.map((name) => [name, secret])),
      },
      exports: { Keep: { type: "durable-object", storage: "sqlite" } },
      domains: [process.env.OWNER_HOST],
      manifest: { type: "partial", mainModule: "index.mjs", modules: {} },
    },
    null,
    2,
  ),
);

// The keys go from 1Password to Cloudflare without being written anywhere.
const deploy = `cf deploy --prebuilt --secrets-file <(env | grep -E "^(${keys.join("|")})=")`;
if (process.argv[2] === "keys")
  run(process.env.OP ?? "op", "run", "--env-file=.env.private", "--", "bash", "-c", deploy);
else run("cf", "deploy", "--prebuilt");
