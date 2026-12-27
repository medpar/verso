// Makes a link that creates one passkey for the private copy, and opens it. It works once, for a day.
// `npm run invite -- copy` puts it on the clipboard instead, for another device.
import { execFileSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";

const token = randomBytes(32).toString("base64url");
const hash = createHash("sha256").update(token).digest("base64url");
// The server gets the hash. The token is only in the link, after the #, which browsers do not send.
execFileSync(
  "cf",
  [
    "workers",
    "secrets",
    "update",
    "INVITE",
    "--worker",
    "verso",
    "--type",
    "secret_text",
    "--text",
    `${hash}.${Date.now() + 86_400_000}`,
  ],
  { stdio: ["ignore", "ignore", "inherit"] },
);
const home = `https://${process.env.OWNER_HOST}`;
// Cloudflare takes some seconds to give the new secret to every server.
const accepted = () =>
  fetch(`${home}/api/my?do=add`, { method: "POST", body: JSON.stringify({ invite: token }) }).then((r) => r.ok);
for (let tries = 0; !(await accepted()); tries++) {
  if (tries === 30) throw new Error("The server does not accept the invitation. Try again.");
  await new Promise((go) => setTimeout(go, 1000));
}
const link = `${home}/#invite=${token}`;
if (process.argv[2] === "copy") execFileSync("pbcopy", { input: link });
else execFileSync("open", [link]);
console.log(
  process.argv[2] === "copy" ? "The invitation is on the clipboard." : "The invitation is open in your browser.",
);
